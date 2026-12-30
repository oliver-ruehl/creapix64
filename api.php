<?php
/**
 * Creapix64 — server-side storage (no database).
 *   GET  api.php?get=c64.kla|c64.png|settings.json|brushes.bin|backup.kla|list
 *   POST api.php  { name: "c64.kla"|..., data: "<base64>" }  (or ?save=...)
 * Files live in ./data/, web-protected by .htaccess. Writes use flock + atomic rename.
 */
header('Content-Type: application/json; charset=utf-8');

$storeDir = __DIR__ . '/data';
if (!is_dir($storeDir)) @mkdir($storeDir, 0700, true);
if (is_dir($storeDir) && !file_exists($storeDir . '/.htaccess')) {
    @file_put_contents($storeDir . '/.htaccess', "Require all denied\n");
}

$ALLOWED = ['c64.kla', 'c64.png', 'settings.json', 'brushes.bin', 'backup.kla', 'backup.png', 'autosave.kla'];
$MAX_BYTES = 2 * 1024 * 1024;

function send($code, $obj) {
    http_response_code($code);
    echo json_encode($obj);
    exit;
}

function safeName($name) {
    global $ALLOWED;
    return in_array($name, $ALLOWED, true) ? $name : null;
}

$method = $_SERVER['REQUEST_METHOD'];
$lock = @fopen($storeDir . '/.lock', 'c+');
if (!$lock) send(500, ['error' => 'lock_failed']);
if (!flock($lock, LOCK_EX)) send(500, ['error' => 'lock_failed']);

if ($method === 'GET') {
    if (isset($_GET['list'])) {
        $files = [];
        foreach ($ALLOWED as $n) {
            $p = $storeDir . '/' . $n;
            if (file_exists($p)) {
                $files[$n] = ['size' => filesize($p), 'mtime' => filemtime($p)];
            }
        }
        flock($lock, LOCK_UN); fclose($lock);
        send(200, ['files' => $files]);
    }
    $name = safeName($_GET['get'] ?? '');
    if (!$name) { flock($lock, LOCK_UN); fclose($lock); send(400, ['error' => 'bad_name']); }
    $path = $storeDir . '/' . $name;
    if (!file_exists($path)) { flock($lock, LOCK_UN); fclose($lock); send(404, ['error' => 'not_found']); }
    $raw = file_get_contents($path);
    flock($lock, LOCK_UN); fclose($lock);
    send(200, ['name' => $name, 'data' => base64_encode($raw), 'size' => strlen($raw)]);
}

if ($method === 'POST') {
    $body = file_get_contents('php://input');
    $data = json_decode($body, true);
    if (!is_array($data)) { flock($lock, LOCK_UN); fclose($lock); send(400, ['error' => 'bad_json']); }
    $name = safeName($data['name'] ?? ($_GET['save'] ?? ''));
    $b64 = $data['data'] ?? null;
    if (!$name || !is_string($b64)) { flock($lock, LOCK_UN); fclose($lock); send(400, ['error' => 'bad_payload']); }
    $raw = base64_decode($b64, true);
    if ($raw === false || strlen($raw) > $MAX_BYTES) { flock($lock, LOCK_UN); fclose($lock); send(400, ['error' => 'bad_data']); }
    if ($name === 'c64.kla' || $name === 'backup.kla' || $name === 'autosave.kla') {
        if (strlen($raw) !== 10003) { flock($lock, LOCK_UN); fclose($lock); send(400, ['error' => 'bad_kla_size']); }
    }
    if ($name === 'settings.json' || $name === 'brushes.bin') {
        $json = json_decode($raw, true);
        if ($name === 'settings.json' && !is_array($json)) { flock($lock, LOCK_UN); fclose($lock); send(400, ['error' => 'bad_settings']); }
    }
    $tmp = $storeDir . '/.tmp.' . bin2hex(random_bytes(6));
    if (file_put_contents($tmp, $raw) === false) { @unlink($tmp); flock($lock, LOCK_UN); fclose($lock); send(500, ['error' => 'write_failed']); }
    if (!rename($tmp, $storeDir . '/' . $name)) { @unlink($tmp); flock($lock, LOCK_UN); fclose($lock); send(500, ['error' => 'rename_failed']); }
    flock($lock, LOCK_UN); fclose($lock);
    send(200, ['ok' => true, 'name' => $name, 'size' => strlen($raw)]);
}

flock($lock, LOCK_UN); fclose($lock);
send(405, ['error' => 'method_not_allowed']);
