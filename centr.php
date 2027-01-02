<?php
// Приём сводок от музыкальных центров AllVision Музыка (задание чата «Настройка HomePod» 02.01.2027; владелец: «открываю всем, потому что все сейчас
// у нас тестируют»). Центр (app/care.mjs) шлёт POST JSON без cookie: {id, key, a: stat | log | off, ...}. Ответ — короткий JSON, без переадресаций.
// Смотрят сотрудники во вкладке «Центры» кабинета (kab.php). Команд центру здесь нет и не добавлять: центр их не выполняет, это отдельное решение.
declare(strict_types=1);
ini_set('display_errors', '0');
ob_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
require __DIR__ . '/_kab.php';

function centr_reply(int $code, array $body): void {
    if (ob_get_level()) ob_end_clean();
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

const CENTR_BODY_MAX = 1048576;   // тело — не больше 1 МБ
const CENTR_STAT_MAX = 65536;     // сводка — не больше 64 КБ
const CENTR_LOG_CHARS = 200000;   // журнал — до 200 000 знаков
const CENTR_EVERY = 20;           // сводка не чаще раза в 20 с с одного центра
const CENTR_NEW_IP = 20;          // новых центров в сутки с одного адреса
const CENTR_TOTAL = 500;          // центров всего

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') centr_reply(405, ['ok' => false, 'error' => 'method']);
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > CENTR_BODY_MAX) centr_reply(413, ['ok' => false, 'error' => 'size']);
$raw = (string) file_get_contents('php://input', false, null, 0, CENTR_BODY_MAX + 1);
if (strlen($raw) > CENTR_BODY_MAX) centr_reply(413, ['ok' => false, 'error' => 'size']);
$in = json_decode($raw, true);
if (!is_array($in)) centr_reply(400, ['ok' => false, 'error' => 'json']);
$id = (string) ($in['id'] ?? '');
$key = (string) ($in['key'] ?? '');
$a = (string) ($in['a'] ?? '');
if (!preg_match('/^[0-9a-f]{16}$/', $id) || !preg_match('/^[0-9a-f]{48}$/', $key) || !in_array($a, ['stat', 'log', 'off'], true))
    centr_reply(400, ['ok' => false, 'error' => 'fields']);
// сводку проверяем до того, как заводить центр: битый запрос не должен занимать место в списке
if ($a === 'stat') {
    if (!is_array($in['stat'] ?? null)) centr_reply(400, ['ok' => false, 'error' => 'stat']);
    if (strlen((string) json_encode($in['stat'])) > CENTR_STAT_MAX) centr_reply(413, ['ok' => false, 'error' => 'size']);
}

try {
    $db = kab_db();
    $now = time();
    $ts = date('Y-m-d H:i:s', $now);
    if (mt_rand(1, 50) === 1) kab_centr_gc($db);
    $q = $db->prepare('SELECT * FROM centres WHERE id = ?');
    $q->execute([$id]);
    $c = $q->fetch();
    $kh = hash('sha256', $key);

    if (!$c) {
        // первая сводка с новым id заводит центр. Журнал и «выключить» от незнакомого центра не принимаем
        if ($a !== 'stat') centr_reply(404, ['ok' => false, 'error' => 'unknown']);
        // адрес — только хешем с солью сайта и только на сутки: для предела новых центров с одного адреса
        $salt = kab_kv_get('centr_salt')['s'] ?? '';
        if ($salt === '') { $salt = bin2hex(random_bytes(16)); kab_kv_set('centr_salt', ['s' => $salt]); }
        $iph = hash_hmac('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? ''), $salt);
        $db->prepare('DELETE FROM centr_new WHERE t < ?')->execute([$now - 86400]);
        $n = $db->prepare('SELECT COUNT(*) FROM centr_new WHERE iph = ?');
        $n->execute([$iph]);
        if ((int) $n->fetchColumn() >= CENTR_NEW_IP) centr_reply(429, ['ok' => false, 'error' => 'rate']);
        if ((int) $db->query('SELECT COUNT(*) FROM centres')->fetchColumn() >= CENTR_TOTAL) centr_reply(429, ['ok' => false, 'error' => 'full']);
        $db->prepare('INSERT OR IGNORE INTO centres (id, key_hash, created_at) VALUES (?, ?, ?)')->execute([$id, $kh, $ts]);
        $db->prepare('INSERT INTO centr_new (iph, t) VALUES (?, ?)')->execute([$iph, $now]);
        $q->execute([$id]);
        $c = $q->fetch();
    }
    if (!$c || !hash_equals((string) $c['key_hash'], $kh)) centr_reply(403, ['ok' => false, 'error' => 'key']);

    if ($a === 'stat') {
        if ($now - (int) $c['last_t'] < CENTR_EVERY) centr_reply(429, ['ok' => false, 'error' => 'rate']);
        $s = kab_centr_stat($in['stat']);
        $prev = json_decode((string) $c['stat'], true) ?: [];
        // перезапуск программы: run меньше, чем в прошлой сводке (первая сводка — тоже запуск). Время — сервера, последние 20
        $runs = json_decode((string) $c['runs'], true) ?: [];
        if ($s['run'] !== null && (!isset($prev['run']) || $s['run'] < (float) $prev['run'])) {
            $runs[] = date('Y-m-d H:i:s', $now - (int) $s['run']);
            $runs = array_slice($runs, -20);
        }
        // включённая комната не на связи: с какого времени (предупреждение — дольше 10 минут)
        $bad0 = json_decode((string) $c['bad'], true) ?: [];
        $bad = [];
        foreach ($s['rooms'] as $r) if ($r['on'] && !in_array($r['st'], ['ready', 'off'], true) && $r['n'] !== '') $bad[$r['n']] = (int) ($bad0[$r['n']] ?? $now);
        $db->prepare('UPDATE centres SET stat = ?, stat_at = ?, last_t = ?, runs = ?, bad = ?, off = 0 WHERE id = ?')
            ->execute([json_encode($s, JSON_UNESCAPED_UNICODE), $ts, $now, json_encode($runs), json_encode($bad, JSON_UNESCAPED_UNICODE), $id]);
        centr_reply(200, $c['log_req'] ? ['ok' => true, 'log' => true] : ['ok' => true]);
    }

    if ($a === 'log') {
        if (!$c['log_req']) centr_reply(409, ['ok' => false, 'error' => 'not_requested']);
        $log = $in['log'] ?? null;
        if (!is_string($log)) centr_reply(400, ['ok' => false, 'error' => 'log']);
        if (!mb_check_encoding($log, 'UTF-8')) $log = mb_convert_encoding($log, 'UTF-8', 'UTF-8');
        $log = mb_substr($log, 0, CENTR_LOG_CHARS);
        $db->beginTransaction();
        $db->prepare('INSERT INTO centr_logs (cid, created_at, size, body) VALUES (?, ?, ?, ?)')->execute([$id, $ts, strlen($log), $log]);
        $db->prepare('DELETE FROM centr_logs WHERE cid = ? AND id NOT IN (SELECT id FROM centr_logs WHERE cid = ? ORDER BY id DESC LIMIT 3)')->execute([$id, $id]);
        $db->prepare('UPDATE centres SET log_req = NULL WHERE id = ?')->execute([$id]);
        $db->commit();
        kab_centr_gc($db);
        centr_reply(200, ['ok' => true]);
    }

    // off: владелец центра выключил помощь — пометить, снять запрос журнала, удалить журналы этого центра
    $db->beginTransaction();
    $db->prepare('UPDATE centres SET off = 1, off_at = ?, log_req = NULL WHERE id = ?')->execute([$ts, $id]);
    $db->prepare('DELETE FROM centr_logs WHERE cid = ?')->execute([$id]);
    $db->commit();
    centr_reply(200, ['ok' => true]);
} catch (Throwable $e) {
    kab_log('centr: ' . $e->getMessage());
    centr_reply(503, ['ok' => false, 'error' => 'db']);
}
