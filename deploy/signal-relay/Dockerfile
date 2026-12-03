# Relay to signal-cli's HTTP daemon, which only binds host loopback.
FROM alpine:3.20
RUN apk add --no-cache socat
CMD ["socat", "TCP-LISTEN:8081,bind=172.24.0.1,fork,reuseaddr", "TCP:127.0.0.1:8081"]
