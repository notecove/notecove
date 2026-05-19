# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.0.6"

  on_arm do
    sha256 "0484fa79bcdb04e32d4cca82ba49b86c22fbbdc9798215655564bbcc3986e542"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "57f4dafcc5c2518b97310d91fe4772beb88ab5cb653c472d413c30e9e49ac058"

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
