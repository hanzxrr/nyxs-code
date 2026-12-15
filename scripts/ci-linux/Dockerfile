# The Linux side of CI (.github/workflows/ci.yml) on this PC: Ubuntu 22.04 as the `rust` job's
# runner, its WebKit/GTK build deps, stable Rust with clippy and rustfmt, and the Node of .nvmrc.
# Built and run by scripts/ci-local.mjs --linux; nothing here is shipped.
FROM ubuntu:22.04

ARG NODE_VERSION=24
ENV DEBIAN_FRONTEND=noninteractive \
    CARGO_HOME=/usr/local/cargo \
    RUSTUP_HOME=/usr/local/rustup \
    PATH=/usr/local/cargo/bin:$PATH \
    CI=true

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl xz-utils build-essential pkg-config libssl-dev file software-properties-common gpg-agent \
      libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev \
    && rm -rf /var/lib/apt/lists/*

# GitHub's runner images install the latest git from this PPA; Ubuntu's own 2.34 answered
# `git status` differently in gitState.test.ts.
RUN add-apt-repository -y ppa:git-core/ppa && apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://deb.nodesource.com/setup_${NODE_VERSION}.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable \
      --component clippy --component rustfmt

WORKDIR /work
