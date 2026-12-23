ARG GO_VERSION=1.27
FROM golang:${GO_VERSION} AS build
ARG GOPROXY=https://proxy.golang.org,direct
ARG GOSUMDB=sum.golang.org
ENV GOPROXY=$GOPROXY GOSUMDB=$GOSUMDB
WORKDIR /src
COPY . .
RUN n=0; until go mod tidy; do n=$((n+1)); [ $n -ge 3 ] && exit 1; echo "تلاش دوباره برای دانلود ماژول‌ها ($n)"; sleep 5; done \
 && CGO_ENABLED=0 go build -o /out/api ./cmd/api && CGO_ENABLED=0 go build -o /out/worker ./cmd/worker

FROM alpine:3.20
ARG APK_MIRROR=
RUN if [ -n "$APK_MIRROR" ]; then sed -i "s#https\?://dl-cdn.alpinelinux.org/alpine#${APK_MIRROR}#g" /etc/apk/repositories; fi
RUN apk add --no-cache ffmpeg ca-certificates fontconfig font-noto-arabic tzdata
COPY --from=build /out/api /app/api
COPY --from=build /out/worker /app/worker
