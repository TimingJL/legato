# Audiveris (unmodified, AGPL-3.0: https://github.com/Audiveris/audiveris) + a small Node job server.
# Audiveris ships x86-64 Linux builds only: use an x86 droplet.
FROM ubuntu:24.04

ARG AUDIVERIS_VERSION=5.11.0
# Java heap per recognition; with CONCURRENCY jobs at once, keep CONCURRENCY × HEAP under the RAM.
ARG HEAP=1200m

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
      fontconfig fonts-dejavu-core libfreetype6 libasound2t64 libxi6 libxrender1 libxtst6 \
      libgtk-3-0t64 \
      libheif-examples libheif-plugin-libde265 exiftran poppler-utils zip unzip \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-chi-tra tesseract-ocr-chi-sim tesseract-ocr-kor \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && curl -fsSL -o /tmp/audiveris.deb \
      "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb" \
 # Its post-install step only adds a desktop menu entry, which fails without a desktop: skip it.
 && dpkg --unpack /tmp/audiveris.deb \
 && rm -f /var/lib/dpkg/info/audiveris.postinst \
 && apt-get install -f -y --no-install-recommends \
 && rm -rf /tmp/audiveris.deb /var/lib/apt/lists/*

# The packaged launcher asks for an 8 GB heap; cap it so several jobs fit in RAM.
RUN cfg="$(find /opt -name Audiveris.cfg | head -1)" \
 && sed -i "s/-Xmx[0-9]*[gGmM]/-Xmx${HEAP}/" "$cfg" \
 && grep Xmx "$cfg"

RUN useradd -m omr
# Tesseract language data where Audiveris looks for it (TESSDATA_PREFIX and its own config folder).
ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata
RUN mkdir -p /home/omr/.config/AudiverisLtd/audiveris \
 && ln -s "$TESSDATA_PREFIX" /home/omr/.config/AudiverisLtd/audiveris/tessdata \
 && chown -R omr:omr /home/omr

WORKDIR /app
COPY server.mjs lyrics.mjs repair.mjs ./
USER omr
ENV AUDIVERIS=/opt/audiveris/bin/Audiveris OCR_LANGS=eng+chi_tra+chi_sim+kor
EXPOSE 8080
CMD ["node", "server.mjs"]
