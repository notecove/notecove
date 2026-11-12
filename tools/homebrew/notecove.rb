# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.4.1"

  on_arm do
    sha256 "791aac4a826f04916d54a46df04fa8bcb7b0c173e4ad7953b0fc83f89f9763d6"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "27813332e936bff5d966ccf832846f287d17404fbce2d6ade8c6b6fe09590390"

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
