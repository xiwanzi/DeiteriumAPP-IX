# Include at server level, before generic /downloads/ and asset locations.
location ~* ^/downloads/[^./][^/]*\.apk$ {
    root /var/www/deuterium;
    limit_except GET { deny all; }
    limit_req zone=deuterium_apk_requests burst=4 nodelay;
    limit_req_status 429;
    limit_conn deuterium_apk_connections 2;
    limit_conn_status 429;
    limit_rate 1m;
    max_ranges 1;
    error_page 429 = @apk_busy;
    types { application/vnd.android.package-archive apk; }
    add_header Content-Disposition attachment;
    add_header Cache-Control "private, no-cache";
    add_header X-Content-Type-Options nosniff always;
}

location @apk_busy {
    default_type text/plain;
    charset utf-8;
    add_header Retry-After 10 always;
    add_header Cache-Control no-store always;
    add_header X-Content-Type-Options nosniff always;
    return 429 "下载请求过于频繁，请等待当前下载完成或 10 秒后重试。\n";
}
