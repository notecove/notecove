# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.1.0"

  on_arm do
    sha256 "d3887a372d7b6d8beab08cb33801f3124d6bd337d4a73c8987b1bd5c76bbd5a5"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "e5e718d0f4b33fe793612ac687599e6163ca7e3179e9bf1f233dc1137fd0d16f"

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
