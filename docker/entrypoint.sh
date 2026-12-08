#!/bin/sh
# Arquivos que a API grava em server/ (chaves, layouts, certificado A3, XMLs) ficam no volume /dados, para sobreviver a novas imagens.
set -e
D=/dados; S=/app/server
mkdir -p "$D/xmls"
for f in .senha-chave .session-secret agente-ponte.json ajuda-voz.json etiquetas-layout.json ncm-tabela.json nfe-a3.json nfe-danfe.json nfe-logo.bin tela-principal.bin tela-principal.json; do
  [ -e "$S/$f" ] || [ -L "$S/$f" ] || ln -s "$D/$f" "$S/$f"
done
[ -e "$S/xmls" ] || [ -L "$S/xmls" ] || ln -s "$D/xmls" "$S/xmls"
case "$1" in
  api) cd /app/server && exec node src/server.js ;;
  app) cd /app/client && exec node serve.mjs ;;
  *) exec "$@" ;;
esac
