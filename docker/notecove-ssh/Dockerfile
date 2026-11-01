FROM node:20-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends openssh-server && rm -rf /var/lib/apt/lists/*

RUN useradd -m -s /bin/bash testuser

# Place the CLI bundle where the wrapper can find it.
RUN mkdir -p /opt/notecove
COPY packages/cli/dist-bundle /opt/notecove
# Install a better-sqlite3 build matching the container's Node ABI (the bundled
# prebuild targets the host's Node and would segfault here).
WORKDIR /opt/notecove
RUN npm install better-sqlite3 >/tmp/npm-install.log 2>&1 || cat /tmp/npm-install.log
RUN printf '#!/bin/sh\nexec node /opt/notecove/cli.cjs "$@"\n' > /usr/local/bin/notecove && chmod +x /usr/local/bin/notecove

COPY docker/notecove-ssh/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 22
ENTRYPOINT ["/entrypoint.sh"]
