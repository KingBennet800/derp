<?php
/* Derp's pairing relay: it passes encrypted snapshots between paired Derps.
 *
 * Paired Derps share a secret that never leaves them (it travels from the
 * computer to the phone in a QR code). From it each derives a box name, a
 * write token and an encryption key. The relay only ever sees the box name,
 * a hash of the write token, and encrypted bytes: each device keeps one slot
 * in its box (its bookmarks, passwords and open tabs, encrypted with
 * AES-256-GCM on the device), reads the others' slots, and merges them itself.
 *
 *   GET  (X-Derp-Box)                             every slot in the box, as JSON
 *   POST (X-Derp-Box, X-Derp-Token, X-Derp-Device) body: this device's slot
 *   POST (… and X-Derp-Delete: 1)                 removes this device's slot
 *
 * Names and tokens go in headers, so they stay out of the server's logs.
 * Slots nobody updates for 120 days go away, and so does a box only ever one
 * device wrote to (a pairing code nobody scanned), after 3 days. Lives at
 * bennettholland.com/derp-relay.php; data is kept outside public_html. */
declare(strict_types=1);

// Room for thousands of bookmarks and passwords per device, with a ceiling
// on the whole (about 3 GB at worst) so nobody can fill the server.
const MAX_SLOT = 524288;    // bytes per device
const MAX_DEVICES = 6;      // per box, not counting devices gone quiet
const QUIET_DAYS = 30;      // a device this long without a sync makes room for a new one
const MAX_BOXES = 1000;
const NEW_BOXES = 5;        // new boxes per address per day
const OWN_BOXES = 10;       // boxes one address keeps at once
const LONE_DAYS = 3;        // a box with one device goes after this
const KEEP_DAYS = 120;
const RATE = 300;           // requests per address per 10 minutes

header('Content-Type: application/json');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

function done(int $code, ?array $body = null): void
{
    http_response_code($code);
    if ($body !== null) {
        echo json_encode($body);
    }
    exit;
}

function in_window(string $file, int $window): bool
{
    return substr($file, -strlen(".$window")) === ".$window";
}

function slots(string $dir): array
{
    $files = glob("$dir/*.bin");
    return $files === false ? [] : $files;
}

// A counter that parallel requests can't slip past (read and written under a lock).
function bump(string $file): int
{
    $handle = @fopen($file, 'c+');
    if ($handle === false) {
        return 1;
    }
    flock($handle, LOCK_EX);
    $count = (int)stream_get_contents($handle) + 1;
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, (string)$count);
    fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    return $count;
}

// One request at a time changes a box (its token, its slots, or removing it).
function hold(string $dir)
{
    $handle = @fopen("$dir.lock", 'c');
    if ($handle !== false) {
        flock($handle, LOCK_EX);
    }
    return $handle;
}

// Removes a box: its slots, its marks, its token, then the box.
function remove_box(string $dir): void
{
    foreach (glob("$dir/*") ?: [] as $file) {
        @unlink($file);
    }
    @rmdir($dir);
}

$root = dirname(__DIR__) . '/derp-relay';
foreach (['boxes', 'rate'] as $folder) {
    if (!is_dir("$root/$folder") && !@mkdir("$root/$folder", 0700, true) && !is_dir("$root/$folder")) {
        done(500, ['error' => 'storage']);
    }
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$box = strtolower($_SERVER['HTTP_X_DERP_BOX'] ?? '');
if ($method === 'GET' && $box === '') {
    done(200, ['relay' => 'derp', 'version' => 1]);
}
if (!preg_match('/^[0-9a-f]{64}$/', $box)) {
    done(400, ['error' => 'box']);
}

// A gentle limit per address (hashed, never stored as is), in 10-minute windows.
// An IPv6 address counts by its /64: one home or phone has a whole one.
$address = $_SERVER['REMOTE_ADDR'] ?? '';
if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
    $address = bin2hex(substr((string)inet_pton($address), 0, 8)) . '/64';
}
$window = intdiv(time(), 600);
$who = substr(hash('sha256', $address . '|derp-relay'), 0, 32);
if (bump("$root/rate/$who.$window") > RATE) {
    done(429, ['error' => 'slow down']);
}

// Now and then, sweep: old rate counters, slots nobody updates, empty boxes.
// (DERP_RELAY_SWEEP=1 sweeps on every request, for tests/relay.py.)
if (random_int(1, max(1, (int)(getenv('DERP_RELAY_SWEEP') ?: 50))) === 1) {
    foreach (glob("$root/rate/*") ?: [] as $file) {
        if (!in_window($file, $window) && !in_window($file, intdiv(time(), 86400))) {
            @unlink($file);
        }
    }
    $old = time() - KEEP_DAYS * 86400;
    $lone = time() - LONE_DAYS * 86400;
    foreach (glob("$root/boxes/*", GLOB_ONLYDIR) ?: [] as $dir) {
        $lock = hold($dir);
        foreach (slots($dir) as $file) {
            if (filemtime($file) < $old) {
                @unlink($file);
            }
        }
        // (Writes left half-done, an hour on.)
        foreach (glob("$dir/*.tmp") ?: [] as $file) {
            if (filemtime($file) < time() - 3600) {
                @unlink($file);
            }
        }
        // (Boxes from before the relay marked pairs: two devices make one.)
        if (count(slots($dir)) >= 2) {
            @touch("$dir/paired");
        }
        $made = @filemtime("$dir/token") ?: @filemtime($dir) ?: time();
        $empty = !slots($dir) && $made < time() - 3600;
        // A box only one device ever wrote to: a pairing code nobody scanned.
        $unpaired = !file_exists("$dir/paired") && $made < $lone;
        if ($empty || $unpaired) {
            remove_box($dir);
        }
        if ($lock !== false) {
            fclose($lock);
        }
    }
    // Locks left by requests for boxes that don't exist (or no longer do).
    foreach (glob("$root/boxes/*.lock") ?: [] as $file) {
        if (!is_dir(substr($file, 0, -5)) && filemtime($file) < time() - 3600) {
            @unlink($file);
        }
    }
}

$dir = "$root/boxes/$box";

if ($method === 'GET') {
    $slots = [];
    foreach (slots($dir) as $file) {
        $slots[basename($file, '.bin')] = ['at' => filemtime($file), 'data' => base64_encode((string)file_get_contents($file))];
    }
    ksort($slots);
    $etag = '"' . hash('sha256', json_encode($slots)) . '"';
    header("ETag: $etag");
    if (trim($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) {
        done(304);
    }
    done(200, ['slots' => (object)$slots]);
}

if ($method !== 'POST') {
    done(405, ['error' => 'method']);
}
$device = strtolower($_SERVER['HTTP_X_DERP_DEVICE'] ?? '');
$token = strtolower($_SERVER['HTTP_X_DERP_TOKEN'] ?? '');
if (!preg_match('/^[0-9a-f]{32}$/', $device) || !preg_match('/^[0-9a-f]{64}$/', $token)) {
    done(400, ['error' => 'device or token']);
}
$leaving = ($_SERVER['HTTP_X_DERP_DELETE'] ?? '') === '1';

// The first write to a box sets its token; every later write must match it.
// (A box left without one, by a write that stopped partway, gets one too.)
$lock = hold($dir);
if (!file_exists("$dir/token")) {
    if ($leaving) {
        done(204);
    }
    if (!is_dir($dir)) {
        if (count(glob("$root/boxes/*", GLOB_ONLYDIR) ?: []) >= MAX_BOXES) {
            done(507, ['error' => 'full']);
        }
        if (count(glob("$root/boxes/*/by-$who") ?: []) >= OWN_BOXES) {
            done(429, ['error' => 'too many boxes']);
        }
        if (bump("$root/rate/new-$who." . intdiv(time(), 86400)) > NEW_BOXES) {
            done(429, ['error' => 'too many new boxes today']);
        }
        if (!@mkdir($dir, 0700) && !is_dir($dir)) {
            done(500, ['error' => 'storage']);
        }
        @touch("$dir/by-$who");
    }
    $temp = "$dir/token.tmp";
    if (@file_put_contents($temp, hash('sha256', $token)) === false || !@rename($temp, "$dir/token")) {
        done(500, ['error' => 'storage']);
    }
}
if (!hash_equals((string)@file_get_contents("$dir/token"), hash('sha256', $token))) {
    done(403, ['error' => 'token']);
}

if ($leaving) {
    @unlink("$dir/$device.bin");
    if (!slots($dir)) {
        remove_box($dir);
    }
    done(204);
}

$body = file_get_contents('php://input', false, null, 0, MAX_SLOT + 1);
if ($body === false || $body === '' || strlen($body) > MAX_SLOT) {
    done(413, ['error' => 'size']);
}
if (!file_exists("$dir/$device.bin")) {
    // A new device: devices gone quiet (Derp reinstalled, a phone given away)
    // make room for it, the quietest first.
    $quiet = time() - QUIET_DAYS * 86400;
    $slots = slots($dir);
    usort($slots, fn($a, $b) => filemtime($a) <=> filemtime($b));
    while (count($slots) >= MAX_DEVICES && filemtime($slots[0]) < $quiet) {
        @unlink(array_shift($slots));
    }
    if (count($slots) >= MAX_DEVICES) {
        done(409, ['error' => 'too many devices']);
    }
    // A second device: the box is a pair now, not a code nobody scanned.
    if ($slots) {
        @touch("$dir/paired");
    }
}
$temp = "$dir/$device.tmp";
if (@file_put_contents($temp, $body, LOCK_EX) === false || !@rename($temp, "$dir/$device.bin")) {
    done(500, ['error' => 'storage']);
}
done(204);
