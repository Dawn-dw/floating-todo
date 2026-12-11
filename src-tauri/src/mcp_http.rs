use crate::mcp_protocol::{handle_jsonrpc_message, SERVER_NAME, SERVER_VERSION};
use crate::todo_store::SharedStore;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use uuid::Uuid;

const MAX_BODY_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub running: bool,
    pub enabled: bool,
    pub port: u16,
    pub url: String,
    pub data_path: String,
    pub last_error: Option<String>,
}

struct RunningServer {
    port: u16,
    shutdown: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

pub struct McpServerManager {
    store: Arc<SharedStore>,
    inner: Mutex<ManagerInner>,
}

struct ManagerInner {
    enabled: bool,
    port: u16,
    last_error: Option<String>,
    server: Option<RunningServer>,
}

impl McpServerManager {
    pub fn new(store: Arc<SharedStore>, enabled: bool, port: u16) -> Self {
        Self {
            store,
            inner: Mutex::new(ManagerInner {
                enabled,
                port,
                last_error: None,
                server: None,
            }),
        }
    }

    pub fn reconfigure(&self, enabled: bool, port: u16) -> McpServerStatus {
        let mut guard = self.inner.lock().unwrap();

        let same_running = guard
            .server
            .as_ref()
            .map(|s| s.port == port && !s.shutdown.load(Ordering::Relaxed))
            .unwrap_or(false);

        if enabled && same_running {
            guard.enabled = true;
            guard.port = port;
            guard.last_error = None;
            return self.build_status(&guard);
        }

        // Stop existing server if running
        Self::stop_locked(&mut guard);

        guard.enabled = enabled;
        guard.port = port;
        guard.last_error = None;

        if enabled {
            match Self::spawn_server(self.store.clone(), port) {
                Ok(running) => {
                    guard.server = Some(running);
                }
                Err(err) => {
                    guard.last_error = Some(err);
                }
            }
        }

        self.build_status(&guard)
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            Self::stop_locked(&mut guard);
        }
    }

    pub fn status(&self) -> McpServerStatus {
        let guard = self.inner.lock().unwrap();
        self.build_status(&guard)
    }

    fn build_status(&self, guard: &ManagerInner) -> McpServerStatus {
        let running = guard
            .server
            .as_ref()
            .map(|s| !s.shutdown.load(Ordering::Relaxed))
            .unwrap_or(false);
        McpServerStatus {
            running,
            enabled: guard.enabled,
            port: guard.port,
            url: format!("http://127.0.0.1:{}/mcp", guard.port),
            data_path: self.store.data_path().to_string_lossy().to_string(),
            last_error: guard.last_error.clone(),
        }
    }

    fn stop_locked(guard: &mut ManagerInner) {
        if let Some(mut srv) = guard.server.take() {
            srv.shutdown.store(true, Ordering::SeqCst);
            // Wake the listener immediately
            let _ = TcpStream::connect(("127.0.0.1", srv.port));
            if let Some(handle) = srv.handle.take() {
                let _ = handle.join();
            }
        }
    }

    fn spawn_server(store: Arc<SharedStore>, port: u16) -> Result<RunningServer, String> {
        let addr = format!("127.0.0.1:{}", port);
        let listener = TcpListener::bind(&addr)
            .map_err(|e| format!("Failed to bind {}: {}", addr, e))?;
        let _ = listener.set_nonblocking(false);

        let shutdown = Arc::new(AtomicBool::new(false));
        let shutdown_flag = shutdown.clone();
        let session_id = Arc::new(Uuid::new_v4().to_string());

        let handle = thread::Builder::new()
            .name(format!("floating-todo-mcp-{}", port))
            .spawn(move || {
                for incoming in listener.incoming() {
                    if shutdown_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    if let Ok(stream) = incoming {
                        let st = store.clone();
                        let sid = session_id.clone();
                        thread::spawn(move || {
                            let _ = handle_connection(stream, &st, port, &sid);
                        });
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn MCP server thread: {}", e))?;

        Ok(RunningServer {
            port,
            shutdown,
            handle: Some(handle),
        })
    }
}

impl Drop for McpServerManager {
    fn drop(&mut self) {
        self.stop();
    }
}

fn is_allowed_origin(origin: &str) -> bool {
    let lower = origin.trim().to_ascii_lowercase();
    if lower.is_empty() || lower == "null" {
        return true;
    }
    let without_scheme = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
        .or_else(|| lower.strip_prefix("tauri://"))
        .unwrap_or(&lower);
    let host = without_scheme
        .split('/')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("");
    matches!(
        host,
        "localhost" | "127.0.0.1" | "[::1]" | "tauri.localhost"
    )
}

struct HttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn read_chunked_body<R: BufRead>(reader: &mut R) -> Result<Vec<u8>, String> {
    let mut body = Vec::new();
    loop {
        let mut size_line = String::new();
        let n = reader
            .read_line(&mut size_line)
            .map_err(|e| format!("Failed reading chunk size: {}", e))?;
        if n == 0 {
            break;
        }
        let hex = size_line.split(';').next().unwrap_or("").trim();
        let chunk_size = usize::from_str_radix(hex, 16)
            .map_err(|_| format!("Invalid chunk size: {}", hex))?;
        if chunk_size == 0 {
            // Drain trailing CRLF / trailer lines
            let mut trailer = String::new();
            let _ = reader.read_line(&mut trailer);
            break;
        }
        if body.len() + chunk_size > MAX_BODY_BYTES {
            return Err("Payload too large".to_string());
        }
        let mut buf = vec![0u8; chunk_size];
        reader
            .read_exact(&mut buf)
            .map_err(|e| format!("Failed reading chunk body: {}", e))?;
        body.extend_from_slice(&buf);
        let mut crlf = [0u8; 2];
        let _ = reader.read_exact(&mut crlf);
    }
    Ok(body)
}

fn read_http_request(stream: &TcpStream) -> Result<Option<HttpRequest>, String> {
    let mut reader = BufReader::new(stream);
    let mut request_line = String::new();
    let n = reader
        .read_line(&mut request_line)
        .map_err(|e| e.to_string())?;
    if n == 0 {
        return Ok(None);
    }

    let mut parts = request_line.trim().split_whitespace();
    let method = parts.next().unwrap_or("").to_ascii_uppercase();
    let raw_target = parts.next().unwrap_or("/");
    let path = raw_target.split('?').next().unwrap_or("/").to_string();

    let mut headers = HashMap::new();
    loop {
        let mut line = String::new();
        let read = reader.read_line(&mut line).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    let is_chunked = headers
        .get("transfer-encoding")
        .map(|v| v.to_ascii_lowercase().contains("chunked"))
        .unwrap_or(false);

    let body = if is_chunked {
        read_chunked_body(&mut reader)?
    } else if let Some(cl) = headers.get("content-length") {
        let len: usize = cl.parse().map_err(|_| "Invalid Content-Length".to_string())?;
        if len > MAX_BODY_BYTES {
            return Err("Payload too large".to_string());
        }
        let mut buf = vec![0u8; len];
        if len > 0 {
            reader.read_exact(&mut buf).map_err(|e| e.to_string())?;
        }
        buf
    } else {
        Vec::new()
    };

    Ok(Some(HttpRequest {
        method,
        path,
        headers,
        body,
    }))
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: Option<&str>,
    extra_headers: &[(&str, &str)],
    body: &[u8],
) -> std::io::Result<()> {
    let mut resp = format!(
        "HTTP/1.1 {}\r\nContent-Length: {}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version\r\nAccess-Control-Expose-Headers: Mcp-Session-Id\r\n",
        status,
        body.len()
    );
    if let Some(ct) = content_type {
        resp.push_str(&format!("Content-Type: {}\r\n", ct));
    }
    for (k, v) in extra_headers {
        resp.push_str(&format!("{}: {}\r\n", k, v));
    }
    resp.push_str("\r\n");
    stream.write_all(resp.as_bytes())?;
    if !body.is_empty() {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn handle_connection(
    mut stream: TcpStream,
    store: &SharedStore,
    port: u16,
    session_id: &str,
) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));

    let req = match read_http_request(&stream) {
        Ok(Some(r)) => r,
        Ok(None) => return Ok(()),
        Err(err) => {
            let body = serde_json::to_vec(&json!({ "error": err })).unwrap_or_default();
            return write_response(
                &mut stream,
                "400 Bad Request",
                Some("application/json; charset=utf-8"),
                &[],
                &body,
            );
        }
    };

    if let Some(origin) = req.headers.get("origin") {
        if !is_allowed_origin(origin) {
            let body = serde_json::to_vec(&json!({
                "error": "Forbidden Origin: only localhost origins are permitted"
            }))
            .unwrap_or_default();
            return write_response(
                &mut stream,
                "403 Forbidden",
                Some("application/json; charset=utf-8"),
                &[],
                &body,
            );
        }
    }

    if req.method == "OPTIONS" {
        return write_response(&mut stream, "204 No Content", None, &[], &[]);
    }

    let path = req.path.trim_end_matches('/');
    let path = if path.is_empty() { "/" } else { path };

    match (req.method.as_str(), path) {
        ("GET", "/health") | ("GET", "/") => {
            let payload = json!({
                "status": "ok",
                "name": SERVER_NAME,
                "version": SERVER_VERSION,
                "port": port,
                "url": format!("http://127.0.0.1:{}/mcp", port),
                "dataPath": store.data_path().to_string_lossy()
            });
            let body = serde_json::to_vec(&payload).unwrap_or_default();
            write_response(
                &mut stream,
                "200 OK",
                Some("application/json; charset=utf-8"),
                &[],
                &body,
            )
        }
        ("POST", "/mcp") => {
            let parsed: Value = match serde_json::from_slice(&req.body) {
                Ok(v) => v,
                Err(e) => {
                    let err_body = serde_json::to_vec(&json!({
                        "jsonrpc": "2.0",
                        "id": Value::Null,
                        "error": {
                            "code": -32700,
                            "message": format!("Parse error: {}", e)
                        }
                    }))
                    .unwrap_or_default();
                    return write_response(
                        &mut stream,
                        "400 Bad Request",
                        Some("application/json; charset=utf-8"),
                        &[],
                        &err_body,
                    );
                }
            };

            let sid_header = [("Mcp-Session-Id", session_id)];

            if let Some(batch) = parsed.as_array() {
                if batch.is_empty() {
                    let err_body = serde_json::to_vec(&json!({
                        "jsonrpc": "2.0",
                        "id": Value::Null,
                        "error": { "code": -32600, "message": "Empty batch" }
                    }))
                    .unwrap_or_default();
                    return write_response(
                        &mut stream,
                        "400 Bad Request",
                        Some("application/json; charset=utf-8"),
                        &sid_header,
                        &err_body,
                    );
                }
                let mut responses = Vec::new();
                for msg in batch.iter().cloned() {
                    if let Some(resp) = handle_jsonrpc_message(store, msg) {
                        responses.push(resp);
                    }
                }
                if responses.is_empty() {
                    return write_response(&mut stream, "202 Accepted", None, &sid_header, &[]);
                }
                let body = serde_json::to_vec(&Value::Array(responses)).unwrap_or_default();
                return write_response(
                    &mut stream,
                    "200 OK",
                    Some("application/json; charset=utf-8"),
                    &sid_header,
                    &body,
                );
            }

            match handle_jsonrpc_message(store, parsed) {
                Some(resp) => {
                    let body = serde_json::to_vec(&resp).unwrap_or_default();
                    write_response(
                        &mut stream,
                        "200 OK",
                        Some("application/json; charset=utf-8"),
                        &sid_header,
                        &body,
                    )
                }
                None => write_response(&mut stream, "202 Accepted", None, &sid_header, &[]),
            }
        }
        ("DELETE", "/mcp") => {
            let body = serde_json::to_vec(&json!({ "ok": true })).unwrap_or_default();
            write_response(
                &mut stream,
                "200 OK",
                Some("application/json; charset=utf-8"),
                &[],
                &body,
            )
        }
        ("GET", "/mcp") => {
            let body = serde_json::to_vec(&json!({
                "error": "Use POST /mcp for MCP JSON-RPC requests"
            }))
            .unwrap_or_default();
            write_response(
                &mut stream,
                "405 Method Not Allowed",
                Some("application/json; charset=utf-8"),
                &[("Allow", "POST, DELETE, OPTIONS")],
                &body,
            )
        }
        _ => {
            let body = serde_json::to_vec(&json!({
                "error": "Not Found",
                "endpoints": ["GET /health", "POST /mcp"]
            }))
            .unwrap_or_default();
            write_response(
                &mut stream,
                "404 Not Found",
                Some("application/json; charset=utf-8"),
                &[],
                &body,
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::io::{Read, Write};
    use std::net::TcpStream;

    fn pick_free_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    }

    fn send_http(port: u16, raw_request: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(raw_request.as_bytes()).unwrap();
        stream.flush().unwrap();
        let mut resp = String::new();
        stream.read_to_string(&mut resp).unwrap();
        resp
    }

    #[test]
    fn test_http_mcp_health_and_jsonrpc_roundtrip() {
        let data_path = env::temp_dir().join(format!("floating-todo-http-{}.json", Uuid::new_v4()));
        let store = Arc::new(SharedStore::new(data_path.clone()));
        let port = pick_free_port();
        let mgr = McpServerManager::new(store.clone(), true, port);
        let status = mgr.reconfigure(true, port);
        assert!(status.running);
        assert_eq!(status.port, port);

        // GET /health
        let health = send_http(
            port,
            &format!("GET /health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n\r\n", port),
        );
        assert!(health.starts_with("HTTP/1.1 200 OK"));
        assert!(health.contains("\"status\":\"ok\""));

        // POST /mcp initialize
        let init_body = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#;
        let init_req = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            port,
            init_body.len(),
            init_body
        );
        let init_resp = send_http(port, &init_req);
        assert!(init_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(init_resp.contains("Mcp-Session-Id:"));
        assert!(init_resp.contains("\"floating-todo\""));

        // POST /mcp tools/call add_todo
        let add_body = r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"add_todo","arguments":{"quickInput":"明天 15:00 HTTP测试"}}}"#;
        let add_req = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            port,
            add_body.len(),
            add_body
        );
        let add_resp = send_http(port, &add_req);
        assert!(add_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(add_resp.contains("HTTP测试"));

        // Foreign Origin should be rejected with 403
        let bad_origin = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nOrigin: https://evil.example\r\nContent-Length: {}\r\n\r\n{}",
            port,
            init_body.len(),
            init_body
        );
        let forbidden = send_http(port, &bad_origin);
        assert!(forbidden.starts_with("HTTP/1.1 403 Forbidden"));

        mgr.stop();
        let _ = std::fs::remove_file(data_path);
    }
}
