//! Tiny scripted HTTP server for provider tests (no external mock crate).
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Clone)]
pub struct Script {
    pub status: u16,
    pub content_type: &'static str,
    /// (delay before sending, bytes)
    pub chunks: Vec<(Duration, String)>,
}

impl Script {
    pub fn new(status: u16, content_type: &'static str, chunks: &[&str]) -> Self {
        Self {
            status,
            content_type,
            chunks: chunks
                .iter()
                .map(|c| (Duration::ZERO, c.to_string()))
                .collect(),
        }
    }
}

pub struct MockServer {
    pub base_url: String,
    /// Raw request text (head + body) per connection.
    pub requests: Arc<Mutex<Vec<String>>>,
}

/// Serves scripts in order; the last script repeats for any further connections.
pub async fn serve(scripts: Vec<Script>) -> MockServer {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let log = requests.clone();
    tokio::spawn(async move {
        let mut index = 0;
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                return;
            };
            let script = scripts[index.min(scripts.len() - 1)].clone();
            index += 1;
            let log = log.clone();
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut tmp = [0u8; 4096];
                let mut head_end = None;
                while head_end.is_none() {
                    let Ok(n) = socket.read(&mut tmp).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                    head_end = buf.windows(4).position(|w| w == b"\r\n\r\n");
                }
                let head_end = head_end.unwrap() + 4;
                let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
                let content_length = head
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .map(|v| v.trim().parse::<usize>().unwrap_or(0))
                    })
                    .unwrap_or(0);
                while buf.len() < head_end + content_length {
                    let Ok(n) = socket.read(&mut tmp).await else {
                        return;
                    };
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                }
                log.lock()
                    .unwrap()
                    .push(String::from_utf8_lossy(&buf).to_string());

                let header = format!(
                    "HTTP/1.1 {} X\r\nContent-Type: {}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n",
                    script.status, script.content_type
                );
                if socket.write_all(header.as_bytes()).await.is_err() {
                    return;
                }
                for (delay, chunk) in script.chunks {
                    tokio::time::sleep(delay).await;
                    let frame = format!("{:x}\r\n{}\r\n", chunk.len(), chunk);
                    if socket.write_all(frame.as_bytes()).await.is_err() {
                        return;
                    }
                }
                let _ = socket.write_all(b"0\r\n\r\n").await;
                let _ = socket.shutdown().await;
            });
        }
    });
    MockServer { base_url, requests }
}
