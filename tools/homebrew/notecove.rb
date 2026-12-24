# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.5.0"

  on_arm do
    sha256 "0bc3f5e0e35a5d69d16bd3f11224b4f202cb6ad55f2ecfb35f0977ec464c2527"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "72fe82995b75b0d78758bd3c4e125b1d934844cb420cc1f66a37b75a0698a9a0"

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
