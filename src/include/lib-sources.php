<?php
require_once __DIR__ . '/lib-i18n.php';
require_once __DIR__ . '/sources/container.php';
require_once __DIR__ . '/sources/vm.php';
require_once __DIR__ . '/sources/share.php';
require_once __DIR__ . '/sources/disk.php';
require_once __DIR__ . '/sources/user.php';
require_once __DIR__ . '/sources/page.php';
require_once __DIR__ . '/sources/setting.php';

const OMNI_SERVICES = ['container' => '/var/run/dockerd.pid', 'vm' => '/var/run/libvirt/libvirtd.pid'];
const OMNI_MENU_DEPTH = 8;

// The pages of Compose Manager run this command, which takes 0.15 s each time. Unraid's Docker page checks the pid file.
function omni_fast_cond(string $cond): string {
  return preg_replace('~exec\(\'/etc/rc\.d/rc\.docker status \| grep -v "?not"?\'\)~', "is_file('" . OMNI_SERVICES['container'] . "')", $cond);
}

function omni_action(string $id, string $label, array $extra = []): array {
  return ['id' => $id, 'label' => omni_t($label)] + $extra;
}

function omni_query(string $value): string { return str_replace('%2F', '/', rawurlencode($value)); }

// Mirrors find_pages() in Unraid's PageBuilder.php.
function omni_menu(array $page, callable $iniKey, callable $fileKey): string {
  $tokens = preg_split('/\s+/', trim($page['Menu'] ?? ''));
  $first = $tokens[0] ?? '';
  $menu = match ($first[0] ?? '') {
    '' => '',
    '$' => $iniKey($first, $tokens[1] ?? ''),
    '/' => $fileKey($first, $tokens[1] ?? ''),
    default => $first,
  };
  return explode(':', (string)$menu)[0];
}

function omni_page_tree(array $menuOf): array {
  $tree = [];
  foreach ($menuOf as $name => $menu) {
    $root = null;
    for ($depth = 0, $cur = $name; $depth < OMNI_MENU_DEPTH && isset($menuOf[$cur]); $depth++) {
      if ($menuOf[$cur] === 'Tasks') { $root = $cur; break; }
      $cur = $menuOf[$cur];
    }
    if ($root === null) continue;
    $tree[$name] = ['url' => $root === $name ? "/$name" : "/$root/$name", 'root' => $root, 'parent' => $menu];
  }
  return $tree;
}

function omni_page_url(array $tree, string $name, string $default): string { return $tree[$name]['url'] ?? $default; }

function omni_size(float $kb): string {
  $n = $kb * 1024; $units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  for ($u = 0; $n >= 999.5 && $u < count($units) - 1; $u++) $n /= 1000;
  $decimals = $u === 0 || $n >= 99.95 ? 0 : ($n >= 9.995 ? 1 : 2);
  return number_format($n, $decimals) . " {$units[$u]}";
}

// Pages below these menus are buttons and background scripts.
function omni_page_listed(?array $node): bool { return $node && !in_array($node['parent'], ['Buttons', 'xmenu'], true); }

// _() in Unraid's Translations.php makes **text** bold and *text* italic, also without a translation.
function omni_english_text(string $text): string { return preg_replace(['/\*\*(.+?)\*\*/', '/\*(.+?)\*/'], '$1', $text); }

// Replaces the _(text)_ parts, as parse_text() in Unraid's Translations.php does.
function omni_markup_text(string $text, callable $translate): string {
  if (!mb_check_encoding($text, 'UTF-8')) $text = mb_convert_encoding($text, 'UTF-8', 'ISO-8859-1');
  $text = preg_replace_callback('/_\((.+?)\)_/', fn($m) => $translate($m[1]), $text);
  return trim(preg_replace('/\s+/u', ' ', html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5)));
}

// tab_title() in Unraid's PageBuilder.php translates the _(text)_ parts, then the whole title.
function omni_title_text(string $title): string { return omni_translate_text(omni_markup_text($title, 'omni_translate_text')); }
