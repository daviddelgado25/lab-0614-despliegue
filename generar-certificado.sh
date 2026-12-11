#!/usr/bin/env sh
set -eu
export MSYS_NO_PATHCONV=1
mkdir -p nginx/certs
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout nginx/certs/app.daw.local.key \
  -out nginx/certs/app.daw.local.crt \
  -subj "/CN=app.daw.local/O=DAW/OU=DAW0614" \
  -addext "subjectAltName=DNS:app.daw.local,DNS:localhost,IP:127.0.0.1"
printf '\nCertificado generado. NO subas nginx/certs/app.daw.local.key a Git.\n'