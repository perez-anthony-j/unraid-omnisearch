<?php
// Run with -d disable_functions=_ : PHP's gettext extension also has a function _().
$language = [];
function _($text) { global $language; return $language[$text] ?? ['Docker' => 'Hafen', 'Interface' => 'Schnittstelle', 'Schnittstelle eth0' => 'Netz eth0', 'Language' => 'Sprache', 'dark' => 'dunkel', 'Limit' => 'Grenze'][$text] ?? $text; }
const FILES = ['settings' => ['Port' => 'Tab', 'Size' => 'Tab'], 'dockersettings' => ['Port' => 'Seite']];
function parse_plugin($name) { global $language; $language = array_merge($language, FILES[strtolower($name)] ?? []); }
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
eq([$pages['page:Tab'], array_column(omni_pages($site, $tree, fn() => true), 'en', 'id')['page:Tab']], ['Netz eth0', 'Interface eth0'], 'the row of a page has no _( )_ marks');
eq(array_column(omni_pages($site + ['Sub' => ['Title' => 'Sub']], $tree + ['Sub' => ['url' => '/x', 'root' => 'Settings', 'parent' => 'Tab']], fn() => true), 'subtitle', 'id')['page:Sub'], 'Netz eth0', 'nor the row of a page below it');

$language = $all = ['Port' => 'Plugin', 'Size' => 'Plugin', 'Mode' => 'Plugin', 'Theme' => 'Plugin'];
$texts = fn($url) => omni_in_language_of($url, ['Theme' => 'Global', 'Size' => 'Global'], fn() => array_map('_', ['Port', 'Size', 'Theme', 'Mode']));
eq([$texts('/Settings/DockerSettings'), $texts('/Other')], [['Seite', 'Tab', 'Global', 'Plugin'], ['Plugin', 'Global', 'Global', 'Plugin']], 'texts: of the page, its tab, all pages, then the other files');
eq($language, $all, 'the texts are put back');
$one = ['DockerSettings' => ['Title' => 'Docker', 'text' => "_(Port)_:\n: x"]];
eq(omni_settings($one, $tree, fn() => true, fn($url, $build) => omni_in_language_of($url, [], $build))[0]['url'], '/Settings/DockerSettings#omnisearch=Seite|Port', 'the link has the name that its page shows');

echo "\n$pass passed, $fail failed\n";
exit($fail ? 1 : 0);
