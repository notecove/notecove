#!/bin/sh
set -e
mkdir -p /run/sshd
mkdir -p /home/testuser/.ssh
if [ -f /keys/authorized_keys ]; then
  cp /keys/authorized_keys /home/testuser/.ssh/authorized_keys
fi
chown -R testuser:testuser /home/testuser/.ssh
chmod 700 /home/testuser/.ssh
chmod 600 /home/testuser/.ssh/authorized_keys 2>/dev/null || true
mkdir -p /data/remote-sd
chown -R testuser:testuser /data
exec /usr/sbin/sshd -D
