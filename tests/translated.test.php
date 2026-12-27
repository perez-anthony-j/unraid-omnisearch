<?php
// Run with -d disable_functions=_ : PHP's gettext extension also has a function _().
function _($text) { return ['Docker' => 'Hafen', 'Interface' => 'Schnittstelle', 'Schnittstelle eth0' => 'Netz eth0', 'Language' => 'Sprache', 'dark' => 'dunkel', 'Limit' => 'Grenze'][$text] ?? $text; }
$root = dirname(__DIR__);
require "$root/src/include/lib-sources.php";

$pass = 0; $fail = 0;
function eq($a, $b, string $msg): void { global $pass, $fail; $ok = $a === $b; $ok ? $pass++ : $fail++; echo ($ok ? 'PASS ' : 'FAIL ') . "$msg: " . json_encode($a, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n"; }

$tree = omni_page_tree(['Settings' => 'Tasks', 'DockerSettings' => 'Settings', 'Tab' => 'DockerSettings']);
$site = ['DockerSettings' => ['Title' => 'Docker', 'text' => "_(Language)_: <!--search:dark-->\n: x\n_(Limit)_ <?=\$x?>:\n: x\n_(Port)_:\n: x"],
         'Tab' => ['Title' => '_(Interface)_ eth0', 'text' => "_(Port)_:\n: x"]];
$items = omni_settings($site, $tree, fn() => true);
$byId = array_column($items, null, 'id');
eq([$items[0]['title'], $items[0]['en'], $items[0]['id']], ['Sprache', 'Language', 'setting:DockerSettings:Language'], 'the name is translated; the id stays English');
eq($items[0]['url'], '/Settings/DockerSettings#omnisearch=Sprache|Language', 'the link has both names');
eq($byId['setting:DockerSettings:Limit']['url'], '/Settings/DockerSettings#omnisearch=Grenze*|Limit*', 'both names are cut');
eq($items[0]['keywords'], 'dark dunkel', 'keywords in both languages');
eq([isset($byId['setting:DockerSettings:Port']['en']), $byId['setting:DockerSettings:Port']['url']], [false, '/Settings/DockerSettings#omnisearch=Port'], 'no translation: one name');
$pages = array_column(omni_pages($site, $tree, fn() => true), 'title', 'id');
eq([$items[0]['subtitle'], $pages['page:DockerSettings']], ['Hafen', 'Hafen'], 'the page has the same name in its row and above its settings');
eq($items[3]['subtitle'], 'Hafen › Netz eth0', 'a title is translated in parts, then whole');

echo "\n$pass passed, $fail failed\n";
exit($fail ? 1 : 0);
