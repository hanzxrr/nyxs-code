#!/bin/sh
# Cargo's runner on macOS (src-tauri/.cargo/config.toml): signs the dev app, then runs it.
#
# The linker only signs ad hoc, and then the app's identity is the hash of that exact build: the
# keychain asked for the user's secrets again after every Rust change, "Always Allow" or not.
# Signed with a certificate and a fixed identifier, the identity is the same in every build.
#
# The certificate is the first "Apple Development" one in the keychain, or the one named in
# NYXS_DEV_SIGN_IDENTITY ("-" keeps the ad hoc signature). With none, the app runs as built.

bin=$1

case $bin in
  # Tests, also those of the `app` binary, are built in deps/ and run untouched.
  */deps/*) ;;
  */app)
    identity=$NYXS_DEV_SIGN_IDENTITY
    if [ -z "$identity" ]; then
      # By name, so that with several certificates every build picks the same one.
      identity=$(security find-identity -v -p codesigning 2>/dev/null |
        grep '"Apple Development: ' | sort -k 3 | awk 'NR == 1 { print $2 }')
    fi
    if [ -n "$identity" ] && [ "$identity" != "-" ]; then
      # No timestamp: it would need the network on every run.
      codesign --force --timestamp=none --identifier com.nyxs.desktop.dev \
        --sign "$identity" "$bin" ||
        echo "[dev] Couldn't sign $bin: running it as built, so the keychain may ask again." >&2
    fi
    ;;
esac

exec "$@"
