<?php
// Общая защита форм заявок от ботов для всех сайтов ОллВижн (aokol.by, hdl.by, allvision.by, solar/energy.allvision.by, east-ups.by).
// Задание 12.12.2026 («да» владельца на пакет): ловушка, время заполнения, только белорусский телефон, отсев ссылок,
// не больше 3 принятых заявок в час с одного IP, журнал отсеянного на сервере. Капчи нет.
// Источник — D:\Work\Сайты — общее\antibot\antibot.php; сборка каждого сайта копирует файл рядом с lead.php без правок.
//
// Подключение в обработчике (после разбора входных данных, до сохранения и отправки):
//   require __DIR__ . '/antibot.php';
//   $ab = av_antibot($in, 'aokol.by', $dir, $phone, [$name, $comment]);
//   if ($ab['action'] === 'silent') reply(200, ['ok' => true]);            // бот: отвечаем «принято», ничего не шлём
//   if ($ab['action'] === 'phone')  reply(422, ['ok' => false, 'error' => 'phone_by']);  // человеку: подсказка про +375
//   $phone = $ab['phone'];  // нормализованный +375XXXXXXXXX
//   ... сохранить и отправить ...; после успеха: av_antibot_accepted($dir);
declare(strict_types=1);

const AV_AB_MIN_MS = 3000;      // быстрее 3 секунд форму не заполняют
const AV_AB_RATE = 3;           // принятых заявок с одного IP
const AV_AB_RATE_WINDOW = 3600; // за час

/** Телефон любой страны → '+цифры' или '' если это не номер (владелец 17.12.2026: принимаем любые номера, российские обязательно).
 *  Беларусь: 375…, 80…, 0… и 9 цифр без префикса (коды 25, 29, 33, 44, 15, 16, 17, 21, 22, 23) → '+375XXXXXXXXX'.
 *  Россия и Казахстан: +7… / 8… (11 цифр) или 9… (10 цифр) → '+7XXXXXXXXXX'. Остальные страны: от 8 до 15 цифр.
 *  Имя функции прежнее: её зовут lead.php шести сайтов. */
function av_phone_by(string $raw): string {
    $d = preg_replace('/\D+/', '', $raw);
    $n = '';
    if (strlen($d) === 12 && strncmp($d, '375', 3) === 0) $n = substr($d, 3);
    elseif (strlen($d) === 11 && strncmp($d, '80', 2) === 0) $n = substr($d, 2);
    elseif (strlen($d) === 10 && $d[0] === '0') $n = substr($d, 1);
    elseif (strlen($d) === 9) $n = $d;
    if ($n !== '' && preg_match('/^(25|29|33|44|1[5-7]|2[1-3])\d{7}$/', $n)) return '+375' . $n;
    if (strncmp($d, '375', 3) === 0) return strlen($d) === 12 ? '+' . $d : '';
    if (strlen($d) === 11 && ($d[0] === '7' || $d[0] === '8')) return '+7' . substr($d, 1);
    if (strlen($d) === 10 && $d[0] === '9') return '+7' . $d;
    if ($d !== '' && $d[0] === '7' && ltrim($raw)[0] === '+') return '';
    return strlen($d) >= 8 && strlen($d) <= 15 && $d[0] !== '0' ? '+' . $d : '';
}

function av_ab_ip(): string {
    return (string) ($_SERVER['REMOTE_ADDR'] ?? '');
}

function av_ab_mask(string $phone): string {
    $d = preg_replace('/\D+/', '', $phone);
    if ($d === '') return '-';
    $n = strlen($d);
    return $n <= 6 ? str_repeat('*', $n) : substr($d, 0, 5) . str_repeat('*', $n - 7) . substr($d, -2);
}

/** Журнал отсеянного: <data_dir>/antibot.log, одна строка — дата, сайт, причина, номер с маской, IP. В Telegram не уходит. */
function av_ab_log(string $dir, string $site, string $reason, string $phone): void {
    if ($dir === '') return;
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
    $line = implode("\t", [date('Y-m-d H:i:s'), $site, $reason, av_ab_mask($phone), av_ab_ip()]) . "\n";
    @file_put_contents($dir . '/antibot.log', $line, FILE_APPEND | LOCK_EX);
}

function av_ab_rate_file(string $dir): string {
    return $dir . '/ab_rl_' . md5(av_ab_ip());
}

function av_ab_rate_times(string $dir): array {
    $f = av_ab_rate_file($dir);
    $t = is_file($f) ? array_map('intval', (array) @file($f)) : [];
    return array_values(array_filter($t, fn($x) => $x > time() - AV_AB_RATE_WINDOW));
}

/** Отметить принятую заявку (для счётчика 3 в час). Вызывать после сохранения/отправки. */
function av_antibot_accepted(string $dir): void {
    if ($dir === '') return;
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
    $t = av_ab_rate_times($dir);
    $t[] = time();
    @file_put_contents(av_ab_rate_file($dir), implode("\n", $t), LOCK_EX);
}

/**
 * Проверка заявки.
 * $in    — разобранные данные формы (JSON или $_POST); служебные поля: website (ловушка), ab_ms (мс от открытия формы, ставит antibot.js).
 * $texts — поля, которые пишет человек (имя, сообщение, адрес…): в них ищем ссылки.
 * Возвращает ['action' => 'ok'|'silent'|'phone', 'reason' => …, 'phone' => '+375…'].
 */
function av_antibot(array $in, string $site, string $dir, string $phone, array $texts = []): array {
    $res = fn(string $a, string $r, string $p = '') => ['action' => $a, 'reason' => $r, 'phone' => $p];

    // 1. ловушка: скрытое поле видят и заполняют только боты
    if (trim((string) ($in['website'] ?? '')) !== '') {
        av_ab_log($dir, $site, 'ловушка', $phone);
        return $res('silent', 'ловушка');
    }
    // 2. время: поле ставит JavaScript; пусто — скрипт не работал (запрос мимо страницы), меньше 3 с — бот
    $ms = $in['ab_ms'] ?? '';
    if (!is_numeric($ms)) {
        av_ab_log($dir, $site, 'нет отметки времени', $phone);
        return $res('silent', 'нет отметки времени');
    }
    if ((int) $ms < AV_AB_MIN_MS) {
        av_ab_log($dir, $site, 'быстро: ' . (int) $ms . ' мс', $phone);
        return $res('silent', 'быстро');
    }
    // 3. ссылки в имени или сообщении
    foreach ($texts as $t) {
        if (preg_match('~https?:|www\.|\.ru/~iu', (string) $t)) {
            av_ab_log($dir, $site, 'ссылка в тексте', $phone);
            return $res('silent', 'ссылка');
        }
    }
    // 4. частота: не больше 3 принятых заявок в час с одного IP
    if ($dir !== '' && count(av_ab_rate_times($dir)) >= AV_AB_RATE) {
        av_ab_log($dir, $site, 'больше ' . AV_AB_RATE . ' в час с IP', $phone);
        return $res('silent', 'частота');
    }
    // 5. телефон: любой страны, но полный номер; человеку показываем подсказку
    $by = av_phone_by($phone);
    if ($by === '') {
        av_ab_log($dir, $site, 'не похоже на номер', $phone);
        return $res('phone', 'не похоже на номер');
    }
    return $res('ok', '', $by);
}
