#!/bin/sh
# Run before each commit: gives every script a new address so browsers never keep an old copy.
for f in thesaurus matcher parser meaning ocr llm docxgen app; do
  v=$(sha256sum $f.js | cut -c1-8)
  sed -i -E "s#src=\"$f\.js(\?v=[0-9a-f]*)?\"#src=\"$f.js?v=$v\"#" index.html
done
