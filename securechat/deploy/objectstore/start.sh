#!/bin/sh
# SeaweedFS with its S3 API for encrypted attachments. The identity is limited
# to the single media bucket. Only the S3 port is published; the master, volume
# and filer ports have NO authentication, so keep them on the private network.
set -eu
: "${S3_ACCESS_KEY:?}" "${S3_SECRET_KEY:?}" "${S3_BUCKET:?}"
case "$S3_ACCESS_KEY$S3_SECRET_KEY$S3_BUCKET" in
  *[!A-Za-z0-9_.-]*) echo "S3 key, secret and bucket may only use A-Za-z0-9 _ . -" >&2; exit 1 ;;
esac
cat > /tmp/s3.json <<JSON
{"identities":[{"name":"securechat-backend","credentials":[{"accessKey":"${S3_ACCESS_KEY}","secretKey":"${S3_SECRET_KEY}"}],
"actions":["Admin:${S3_BUCKET}","Read:${S3_BUCKET}","Write:${S3_BUCKET}","List:${S3_BUCKET}"]}]}
JSON
exec weed server -dir=/data -s3 -s3.config=/tmp/s3.json -s3.port=8333 \
  -ip="${OBJECTSTORE_HOSTNAME:-objectstore}" -ip.bind=0.0.0.0 \
  -master.volumeSizeLimitMB=256 -volume.max="${OBJECTSTORE_MAX_VOLUMES:-20}"
