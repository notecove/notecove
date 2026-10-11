# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.2.0"

  on_arm do
    sha256 "c9f8b2ac16702233d52017985692d843663deaa1c8f703f9498361a3ab37c0b8"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "24948052632d4b9991ffce637713ddb53f52d55e04ed3f61ff9e80fc94ccca94"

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
