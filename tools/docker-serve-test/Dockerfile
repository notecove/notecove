FROM ubuntu:24.04

RUN apt-get update && apt-get install -y \
    openssh-server \
    nodejs \
    && rm -rf /var/lib/apt/lists/*

# sshd needs this dir
RUN mkdir /var/run/sshd

# Create test user
RUN useradd -m -s /bin/bash testuser
RUN mkdir -p /home/testuser/.ssh && chmod 700 /home/testuser/.ssh

# Authorized key injected at build time via --build-arg
ARG SSH_PUBKEY
RUN echo "$SSH_PUBKEY" > /home/testuser/.ssh/authorized_keys \
    && chmod 600 /home/testuser/.ssh/authorized_keys \
    && chown -R testuser:testuser /home/testuser/.ssh

EXPOSE 22
CMD ["/usr/sbin/sshd", "-D"]
