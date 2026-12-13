//! Where a connector's requests may go.

use std::net::{IpAddr, Ipv6Addr};

use reqwest::Url;

/// `raw` as an address a connector may be reached at: https anywhere, plain http only on this
/// computer or the local network, and never the metadata services of a cloud machine. The same
/// rules as the interface's own requests (`http:default` in `capabilities/default.json`).
pub fn check(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|e| format!("Invalid address {raw}: {e}"))?;
    if allowed(&url) {
        Ok(url)
    } else {
        Err(format!("Nyxs doesn't connect to {raw}: use https, or http only for this computer or the local network"))
    }
}

pub fn allowed(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.');
    let ip = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .parse::<IpAddr>()
        .ok()
        .map(|ip| ip.to_canonical());
    let metadata = match ip {
        Some(IpAddr::V4(v4)) => v4.is_link_local(),
        Some(IpAddr::V6(v6)) => {
            (v6.segments()[0] & 0xffc0) == 0xfe80
                || v6 == Ipv6Addr::new(0xfd00, 0xec2, 0, 0, 0, 0, 0, 0x254)
        }
        None => host == "metadata.google.internal",
    };
    if metadata {
        return false;
    }
    match url.scheme() {
        "https" => true,
        "http" => match ip {
            Some(IpAddr::V4(v4)) => v4.is_loopback() || v4.is_private(),
            Some(IpAddr::V6(v6)) => v6.is_loopback(),
            None => host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local"),
        },
        _ => false,
    }
}

/// Whether two addresses are the same server's: equal once parsed, so the case of the host or a
/// default port doesn't matter, but another path does.
pub fn same(a: &str, b: &str) -> bool {
    match (Url::parse(a.trim()), Url::parse(b.trim())) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// Google Workspace's remote MCP servers (gmailmcp.googleapis.com, calendarmcp…).
pub fn is_google_workspace(url: &Url) -> bool {
    url.host_str()
        .is_some_and(|h| h.ends_with(".googleapis.com") && h.contains("mcp"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_http_only_reaches_this_computer_and_the_local_network() {
        for ok in [
            "https://mcp.linear.app/mcp",
            "http://localhost:4100/api/mcp",
            "http://127.0.0.1:9000/mcp",
            "http://[::1]:9000/mcp",
            "http://192.168.1.20:8080/mcp",
            "http://nas.local/mcp",
        ] {
            assert!(check(ok).is_ok(), "{ok}");
        }
        for no in [
            "http://mcp.linear.app/mcp",
            "http://8.8.8.8/mcp",
            "file:///etc/passwd",
            "not an address",
        ] {
            assert!(check(no).is_err(), "{no}");
        }
    }

    #[test]
    fn the_metadata_services_are_never_reached() {
        for no in [
            "http://169.254.169.254/latest",
            "https://169.254.169.254/",
            "http://[::ffff:169.254.169.254]/",
            "https://[fe80::1]/",
            "http://[fd00:ec2::254]/",
            "http://metadata.google.internal/",
            "https://metadata.google.internal./",
        ] {
            assert!(check(no).is_err(), "{no}");
        }
    }

    #[test]
    fn two_addresses_are_the_same_only_with_the_same_path() {
        assert!(same(
            "https://MCP.linear.app:443/mcp",
            "https://mcp.linear.app/mcp"
        ));
        assert!(!same(
            "https://mcp.linear.app/mcp",
            "https://mcp.linear.app/other"
        ));
        assert!(!same(
            "https://mcp.linear.app/mcp",
            "https://mcp.linear.app.evil.example/mcp"
        ));
        assert!(!same("", ""));
    }
}
