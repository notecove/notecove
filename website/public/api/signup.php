<?php
/**
 * NoteCove Beta Signup Handler
 * Accepts POST with name + email, sends notification email, stores in SQLite.
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

// Handle CORS preflight
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

// Parse input
$input = json_decode(file_get_contents('php://input'), true);

if (!$input) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid JSON']);
    exit;
}

$name = trim($input['name'] ?? '');
$email = trim($input['email'] ?? '');

// Validate
if (empty($name) || empty($email)) {
    http_response_code(400);
    echo json_encode(['error' => 'Name and email are required']);
    exit;
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid email address']);
    exit;
}

// Sanitize
$name = htmlspecialchars($name, ENT_QUOTES, 'UTF-8');
$email = filter_var($email, FILTER_SANITIZE_EMAIL);

// --- Store in SQLite ---
$dbPath = __DIR__ . '/signups.db';
$dbError = null;

try {
    $db = new PDO('sqlite:' . $dbPath);
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

    // Create table — use single quotes inside SQL to avoid PHP escaping issues
    $db->exec("CREATE TABLE IF NOT EXISTS signups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        ip_address TEXT
    )");

    $stmt = $db->prepare('INSERT OR IGNORE INTO signups (name, email, ip_address) VALUES (:name, :email, :ip)');
    $stmt->execute([
        ':name' => $name,
        ':email' => $email,
        ':ip' => $_SERVER['REMOTE_ADDR'] ?? 'unknown',
    ]);

    $isNew = $stmt->rowCount() > 0;
} catch (PDOException $e) {
    error_log('NoteCove signup DB error: ' . $e->getMessage());
    $dbError = $e->getMessage();
    $isNew = true; // Assume new for email purposes
}

// --- Send email notification ---
$notifyEmail = 'support@notecove.io';
$subject = 'NoteCove Beta Signup: ' . $name;
$body = "New beta signup!\n\n"
    . "Name: $name\n"
    . "Email: $email\n"
    . "Time: " . date('Y-m-d H:i:s') . " UTC\n"
    . "IP: " . ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . "\n"
    . ($isNew ? "(New signup)" : "(Duplicate email — already registered)");

$headers = "From: noreply@notecove.io\r\n"
    . "Reply-To: $email\r\n"
    . "Content-Type: text/plain; charset=UTF-8";

$emailSent = @mail($notifyEmail, $subject, $body, $headers);

// Respond
$response = [
    'success' => true,
    'message' => $isNew ? 'Welcome! You\'re on the list.' : 'You\'re already signed up!',
];
if ($dbError) {
    $response['dbWarning'] = $dbError;
}
echo json_encode($response);
