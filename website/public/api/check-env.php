<?php
/**
 * NoteCove Environment Check
 * Drop this on Dreamhost to verify PHP capabilities.
 * DELETE THIS FILE after checking — it exposes server info.
 */

header('Content-Type: text/html; charset=utf-8');
?>
<!DOCTYPE html>
<html>
<head><title>NoteCove Environment Check</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 600px; margin: 40px auto; padding: 0 20px; }
  .ok { color: #16a34a; } .fail { color: #dc2626; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #ddd; padding: 8px; text-align: left; }
  th { background: #f0f0f0; }
</style>
</head>
<body>
<h1>NoteCove Environment Check</h1>
<table>
  <tr><th>Check</th><th>Status</th><th>Value</th></tr>
  <tr>
    <td>PHP Version</td>
    <td class="<?= version_compare(PHP_VERSION, '7.4.0', '>=') ? 'ok' : 'fail' ?>">
      <?= version_compare(PHP_VERSION, '7.4.0', '>=') ? '✅' : '❌' ?>
    </td>
    <td><?= PHP_VERSION ?> (need 7.4+)</td>
  </tr>
  <tr>
    <td>SQLite3 Extension</td>
    <td class="<?= extension_loaded('sqlite3') ? 'ok' : 'fail' ?>">
      <?= extension_loaded('sqlite3') ? '✅' : '❌' ?>
    </td>
    <td><?= extension_loaded('sqlite3') ? 'Available' : 'Missing' ?></td>
  </tr>
  <tr>
    <td>PDO SQLite</td>
    <td class="<?= extension_loaded('pdo_sqlite') ? 'ok' : 'fail' ?>">
      <?= extension_loaded('pdo_sqlite') ? '✅' : '❌' ?>
    </td>
    <td><?= extension_loaded('pdo_sqlite') ? 'Available' : 'Missing' ?></td>
  </tr>
  <tr>
    <td>mail() function</td>
    <td class="<?= function_exists('mail') ? 'ok' : 'fail' ?>">
      <?= function_exists('mail') ? '✅' : '❌' ?>
    </td>
    <td><?= function_exists('mail') ? 'Available' : 'Disabled' ?></td>
  </tr>
  <tr>
    <td>JSON Extension</td>
    <td class="<?= extension_loaded('json') ? 'ok' : 'fail' ?>">
      <?= extension_loaded('json') ? '✅' : '❌' ?>
    </td>
    <td><?= extension_loaded('json') ? 'Available' : 'Missing' ?></td>
  </tr>
  <tr>
    <?php
    $testDir = __DIR__ . '/test_write_check';
    $writable = @mkdir($testDir) && @rmdir($testDir);
    ?>
    <td>Directory Writable</td>
    <td class="<?= $writable ? 'ok' : 'fail' ?>">
      <?= $writable ? '✅' : '❌' ?>
    </td>
    <td><?= $writable ? 'Yes — can create files in api/' : 'No — signups.db will need different location' ?></td>
  </tr>
</table>
<p style="margin-top: 20px; color: #dc2626; font-weight: bold;">
  ⚠️ Delete this file after checking!
</p>
</body>
</html>
