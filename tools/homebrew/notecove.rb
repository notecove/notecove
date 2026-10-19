# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "1.3.0"

  on_arm do
    sha256 "92b8765b002dc4f72ada2f10acba3f343d849cccdf4150e96fd38b3315f47819"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "b458a3d34a1ee6069088d552a2159d215d07ea6e376dacf93fa30c08fc596474"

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
