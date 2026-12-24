#!/bin/sh
# Copies the app, without its tests, to a folder to publish: build-site.sh <folder> <version>
# Browsers keep files from GitHub Pages for 10 minutes, and an ordinary refresh only asks again for the page
# itself. So its scripts and styles get the version in their address, which makes each version new to the browser.
# version.txt is how an open page finds out that there's a newer one (watchVersion in app.js).
set -e
mkdir -p "$1"
cp web/*.html web/*.js web/*.css web/*.svg web/*.png "$1"
cp -r web/vendor "$1"
sed -E -e "s#(src|href)=\"([a-z-]+\.(js|css))\"#\1=\"\2?v=$2\"#" -e "s#name=\"version\" content=\"\"#name=\"version\" content=\"$2\"#" web/index.html > "$1/index.html"
echo "$2" > "$1/version.txt"
# Stop here rather than publish a page that this didn't work on.
grep -q "\"app.js?v=$2\"" "$1/index.html"
grep -q "\"styles.css?v=$2\"" "$1/index.html"
grep -q "content=\"$2\"" "$1/index.html"
