#!/usr/bin/env bash
# Recria o projeto Android (Capacitor) com permissões de GPS e o ícone do app.
set -euo pipefail
cd "$(dirname "$0")"
(cd .. && ./build.sh)
rm -rf www android && cp -r ../dist www && rm -f www/sw.js
npx cap add android
M=android/app/src/main/AndroidManifest.xml
sed -i 's#<uses-permission android:name="android.permission.INTERNET" />#&\n    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />#' "$M"
sed -i 's|<color name="ic_launcher_background">.*</color>|<color name="ic_launcher_background">#F5C400</color>|' android/app/src/main/res/values/ic_launcher_background.xml
python3 - <<'PY'
from PIL import Image, ImageDraw
src = Image.open("../icon-512.png").convert("RGBA")
res = "android/app/src/main/res"
for d, s in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    im = src.resize((s, s), Image.LANCZOS); im.save(f"{res}/mipmap-{d}/ic_launcher.png")
    m = Image.new("L", (s, s), 0); ImageDraw.Draw(m).ellipse((0, 0, s - 1, s - 1), fill=255)
    r = Image.new("RGBA", (s, s), (0, 0, 0, 0)); r.paste(im, (0, 0), m); r.save(f"{res}/mipmap-{d}/ic_launcher_round.png")
    fs = int(s * 108 / 48); fg = Image.new("RGBA", (fs, fs), (0, 0, 0, 0))
    inner = src.resize((int(fs * .62),) * 2, Image.LANCZOS); o = (fs - inner.width) // 2; fg.paste(inner, (o, o), inner)
    fg.save(f"{res}/mipmap-{d}/ic_launcher_foreground.png")
PY
echo "sdk.dir=${ANDROID_HOME:-$HOME/android-sdk}" > android/local.properties
echo "Pronto. Gere o APK com: cd apk/android && ./gradlew assembleDebug"
