FROM python:3.12-alpine
ARG BUILD_ARCH=aarch64
RUN apk add --no-cache curl jq \
 && case "$BUILD_ARCH" in aarch64) A=arm64;; amd64) A=amd64;; *) echo "unsupported $BUILD_ARCH"; exit 1;; esac \
 && curl -fsSL -o /usr/local/bin/cloudflared "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$A" \
 && chmod +x /usr/local/bin/cloudflared
COPY adsb_proxy.py run.sh /
RUN chmod +x /run.sh
CMD ["/run.sh"]
