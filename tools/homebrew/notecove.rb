# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.4.0"

  on_arm do
    sha256 "cabe0d59751cf7dbc329c1f4ed41a343b243dbbf81b47df3065c3b7b59c482e3"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "0c02599e62939f353dbae17e20785826f6f422e80904f453fac90b08f1df36a0"

    url "https://notecove.io/updates/NoteCove-\#{version}.dmg"
  end

  name "NoteCove"
  desc "Local-first notes and tasks that sync through your own cloud storage"
  homepage "https://notecove.io/"

  app "NoteCove.app"

  zap trash: [
    "~/Library/Application Support/NoteCove",
    "~/Library/Application Support/Notecove",
    "~/Library/Caches/com.notecove.desktop",
    "~/Library/Logs/NoteCove",
    "~/Library/Preferences/com.notecove.desktop.plist",
    "~/Library/Saved Application State/com.notecove.desktop.savedState",
  ]
end
