<?php
require_once __DIR__ . '/lib-i18n.php';

const OMNI_SERVICES = ['container' => '/var/run/dockerd.pid', 'vm' => '/var/run/libvirt/libvirtd.pid'];
const OMNI_MENU_DEPTH = 8;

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

const OMNI_TAB_ICONS = ['Dashboard' => 'fa-tachometer', 'Main' => 'fa-hdd-o', 'Shares' => 'fa-folder-o', 'Users' => 'fa-user',
  'Settings' => 'fa-cog', 'Plugins' => 'fa-puzzle-piece', 'Docker' => 'fa-cubes', 'VMs' => 'fa-desktop', 'Apps' => 'fa-th',
  'Tools' => 'fa-wrench', 'Stats' => 'fa-bar-chart', 'About' => 'fa-info-circle', 'Favorites' => 'fa-star'];

// Mirrors process_icon() in Unraid's MainContent.php.
function omni_page_icon(string $icon, string $dir, string $docroot): ?string {
  $icon = trim($icon);
  if (str_ends_with($icon, '.png')) {
    foreach (["$dir/images/$icon", "$dir/$icon"] as $file) if (is_file("$docroot/$file")) return "/$file";
    return null;
  }
  if (str_starts_with($icon, 'icon-')) return $icon;
  if ($icon === '' || $icon[0] === '<') return null;
  return str_starts_with($icon, 'fa-') ? $icon : "fa-$icon";
}

function omni_size(float $kb): string {
  $n = $kb * 1024; $units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  for ($u = 0; $n >= 999.5 && $u < count($units) - 1; $u++) $n /= 1000;
  $decimals = $u === 0 || $n >= 99.95 ? 0 : ($n >= 9.995 ? 1 : 2);
  return number_format($n, $decimals) . " {$units[$u]}";
}

function omni_inherited_icon(array $own, array $tree, string $name): string {
  for ($depth = 0, $cur = $name; $depth < OMNI_MENU_DEPTH && isset($tree[$cur]); $depth++) {
    if ($own[$cur] ?? null) return $own[$cur];
    if ($cur === $tree[$cur]['root']) break;
    $cur = $tree[$cur]['parent'];
  }
  return OMNI_TAB_ICONS[$tree[$name]['root'] ?? ''] ?? 'fa-file-o';
}

function omni_page_subtitle(string $name, array $node, array $titleOf): string {
  if ($node['root'] === $name) return omni_t('tab');
  $menu = $node['parent'];
  return omni_title_text($menu !== 'Tasks' && isset($titleOf[$menu]) ? $titleOf[$menu] : $node['root']);
}

// Pages below these menus are buttons and background scripts.
function omni_page_listed(?array $node): bool { return $node && !in_array($node['parent'], ['Buttons', 'xmenu'], true); }

function omni_pages(array $site, array $tree, callable $enabled, string $docroot = ''): array {
  $own = [];
  foreach ($site as $name => $p) {
    $dir = ltrim(substr((string)($p['root'] ?? ''), strlen($docroot)), '/');
    $own[$name] = omni_page_icon((string)($p['Icon'] ?? ''), $dir, $docroot);
  }
  $titleOf = [];
  foreach ($site as $name => $p) {
    $title = $p['Title'] ?? '';
    if ($title !== '') $titleOf[$name] = $title;
    elseif (($tree[$name]['root'] ?? '') === $name) $titleOf[$name] = $name;
  }
  $items = [];
  foreach ($titleOf as $name => $title) {
    $node = $tree[$name] ?? null;
    if (!omni_page_listed($node) || !$enabled($site[$name])) continue;
    $local = omni_title_text($title); $english = omni_markup_text($title, 'omni_english_text');
    $items[] = [
      'type' => 'page', 'id' => "page:$name", 'title' => $local,
      'subtitle' => omni_page_subtitle($name, $node, $titleOf), 'icon' => omni_inherited_icon($own, $tree, $name),
      'url' => $node['url'], 'actions' => [omni_action('open', 'open')],
    ] + ($local !== $english ? ['en' => $english] : []);
  }
  return $items;
}

// These pages need a parameter, such as the user's name.
const OMNI_SETTING_SKIP = ['UserEdit'];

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

// PHP in a label has a value only on the page.
function omni_label_before_php(string $label): string {
  $label = strtr(substr($label, 0, strpos($label, '<?')), ['_(' => "\x01", ')_' => "\x02"]);
  $openBrackets = $openMarkers = [];
  foreach (str_split($label) as $pos => $char) match ($char) {
    '(' => $openBrackets[] = $pos, ')' => array_pop($openBrackets),
    "\x01" => $openMarkers[] = $pos, "\x02" => array_pop($openMarkers),
    default => null,
  };
  $end = $openBrackets[0] ?? strlen($label);
  foreach ($openMarkers as $pos) if ($pos < $end) $label[$pos] = ' ';
  return trim(strtr(substr($label, 0, $end), ["\x01" => '_(', "\x02" => ')_']));
}

// Unraid's GUI Search (exec.php) defines the comments <!--search:word|word--> and <!--do not index--> in a label's line.
function omni_setting_labels(string $text): array {
  $text = preg_replace_callback('/<!--.*?-->/s', fn($c) => str_contains($c[0], "\n") ? '' : $c[0], $text);
  preg_match_all('/^[ \t]*(_\(.+\)_.*)$/m', $text, $m);
  $labels = [];
  foreach ($m[1] as $line) {
    if (preg_match('/<!--\s*do\s*not\s*index\s*-->/i', $line)) continue;
    $keywords = preg_match('/<!--\s*search:(.*?)-->/i', $line, $k) ? array_filter(array_map('trim', explode('|', $k[1])), 'strlen') : [];
    $line = rtrim(preg_replace('/<!--.*?-->/', '', $line));
    if (!str_ends_with($line, ':')) continue;
    $cut = str_contains($line, '<?');
    $labels[] = ['label' => $cut ? omni_label_before_php($line) : rtrim(substr($line, 0, -1)), 'cut' => $cut, 'keywords' => array_values($keywords)];
  }
  // A cut name can be the same as a full name, which has the better link: the first one is used.
  usort($labels, fn($a, $b) => $a['cut'] <=> $b['cut']);
  return $labels;
}

// A browser reads the page as UTF-8 and shows U+FFFD for each byte that is not valid.
function omni_browser_text(string $text): string {
  $before = mb_substitute_character();
  mb_substitute_character(0xFFFD);
  try { return mb_scrub($text, 'UTF-8'); }
  finally { mb_substitute_character($before); }
}

function omni_setting_item(string $page, string $url, string $subtitle, array $label): ?array {
  $english = omni_markup_text($label['label'], 'omni_english_text');
  $local = omni_markup_text($label['label'], 'omni_translate_text');
  if ($english === '' || $local === '') return null;
  $onPage = omni_markup_text(omni_browser_text($label['label']), 'omni_english_text');
  $names = array_map(fn($name) => rawurlencode($name) . ($label['cut'] ? '*' : ''), array_unique([$local, $english, $onPage]));
  $name = mb_substr("$page:" . str_replace('/', '-', $english), 0, 128); // omni_fav_valid() permits no slash and 128 characters.
  $item = [
    'type' => 'setting', 'id' => "setting:$name",
    'title' => $local, 'subtitle' => $subtitle, 'icon' => 'fa-sliders', 'page' => "page:$page",
    'url' => "$url#omnisearch=" . implode('|', $names), 'actions' => [omni_action('open', 'open')],
  ];
  if ($local !== $english) $item['en'] = $english;
  if ($label['keywords']) $item['keywords'] = implode(' ', array_unique(array_merge($label['keywords'], array_map('omni_translate_text', $label['keywords']))));
  return $item;
}

function omni_setting_subtitle(array $site, array $node, string $title): string {
  $parent = $site[$node['parent']] ?? [];
  $showParent = $node['parent'] !== $node['root'] && ($parent['Type'] ?? '') !== 'menu' && ($parent['Title'] ?? '') !== '';
  return ($showParent ? omni_title_text($parent['Title']) . ' › ' : '') . omni_title_text($title);
}

// $inLanguageOf($url, $build) calls $build with the texts of that page.
function omni_settings(array $site, array $tree, callable $enabled, ?callable $inLanguageOf = null): array {
  $inLanguageOf ??= fn($url, $build) => $build();
  $items = [];
  foreach ($site as $name => $p) {
    $node = $tree[$name] ?? null;
    if (!omni_page_listed($node) || in_array($name, OMNI_SETTING_SKIP, true) || ($p['Title'] ?? '') === '') continue;
    $labels = omni_setting_labels((string)($p['text'] ?? ''));
    if (!$labels || !$enabled($p)) continue;
    $subtitle = omni_setting_subtitle($site, $node, $p['Title']);
    $found = $inLanguageOf($node['url'], fn() => array_map(fn($label) => omni_setting_item($name, $node['url'], $subtitle, $label), $labels));
    foreach (array_filter($found) as $item) $items[$item['id']] ??= $item;
  }
  return array_values($items);
}

// Compose Manager has two pages, and its settings enable one of them.
function omni_compose_url(array $site, array $tree, callable $enabled): string {
  foreach (['Compose', 'compose.manager'] as $page)
    if (isset($site[$page], $tree[$page]) && $enabled($site[$page])) return $tree[$page]['url'];
  return '';
}

// The settings page of Compose Manager can save the folder empty.
function omni_compose_root(array $cfg): string {
  return rtrim(($cfg['PROJECTS_FOLDER'] ?? '') ?: '/boot/config/plugins/compose.manager/projects', '/');
}

// Compose Manager names a stack by its folder, which can differ from the Compose project name. The folder's
// "indirect" file points to Compose files that are somewhere else.
function omni_compose_folders(string $root): array {
  $stacks = [];
  foreach (glob("$root/*", GLOB_ONLYDIR) ?: [] as $path) {
    $read = fn($file) => is_file("$path/$file") ? trim((string)@file_get_contents("$path/$file")) : '';
    $folder = basename($path);
    $name = $read('name');
    $stack = ['folder' => $folder, 'name' => $name !== '' ? $name : $folder];
    // Two stacks that share one directory cannot be told apart: offer no edit.
    foreach (array_unique(array_filter([$path, rtrim($read('indirect'), '/')])) as $dir)
      $stacks[$dir] = array_key_exists($dir, $stacks) ? null : $stack;
  }
  return $stacks;
}

// The Compose stack of each container. Docker Compose labels the containers of every stack; only a stack that Compose Manager
// has gets a folder.
function omni_compose_containers(array $containers, array $folders): array {
  $compose = [];
  foreach ($containers as $ct) {
    $project = $ct['Labels']['com.docker.compose.project'] ?? '';
    if ($project === '') continue;
    $known = $folders[rtrim($ct['Labels']['com.docker.compose.project.working_dir'] ?? '', '/')] ?? null;
    $compose[ltrim($ct['Names'][0] ?? '', '/')] = ['project' => $project, 'name' => $known['name'] ?? $project, 'folder' => $known['folder'] ?? null];
  }
  return $compose;
}

function omni_compose_actions(string $folder, string $name, string $composeUrl): array {
  $url = fn($file) => "$composeUrl#omni-compose&" . http_build_query(['folder' => $folder, 'name' => $name, 'file' => $file]);
  return [omni_action('editCompose', 'editCompose', ['url' => $url('compose')]), omni_action('editEnv', 'editEnv', ['url' => $url('env')])];
}

// getAllInfo() in Unraid's DockerClient.php gives question.png for a container without an icon.
function omni_container_icon(string $icon): string {
  return $icon === '' || str_ends_with($icon, '/dynamix.docker.manager/images/question.png') ? 'icon-docker' : $icon;
}

function omni_containers(array $containers, array $info, string $dockerUrl = '/Docker', string $composeUrl = '', array $compose = []): array {
  $items = [];
  foreach ($containers as $ct) {
    $name = $ct['Name']; $tpl = $info[$name] ?? []; $stack = $compose[$name] ?? null;
    $running = !empty($ct['Running']);
    $url = $tpl['url'] ?? '';
    if (!preg_match('#^https?://#i', $url)) $url = '';
    $shell = preg_match('#^[A-Za-z0-9_./-]{1,64}$#', $tpl['shell'] ?? '') ? $tpl['shell'] : 'sh';
    $actions = $running && $url ? [omni_action('webui', 'openWebui', ['url' => $url, 'newTab' => true])] : [];
    $actions[] = omni_action('logs', 'logs', ['terminal' => ['docker', $name, '.log']]);
    if ($running) array_push($actions,
      omni_action('console', 'console', ['terminal' => ['docker', $name, $shell]]),
      omni_action('stop', 'stop', ['docker' => 'stop', 'confirm' => 'stopConfirm']));
    else $actions[] = omni_action('start', 'start', ['docker' => 'start']);
    if ($composeUrl !== '' && isset($stack['folder'])) array_push($actions, ...omni_compose_actions($stack['folder'], $stack['name'], $composeUrl));
    elseif (!empty($tpl['template']))
      $actions[] = omni_action('edit', 'edit', ['url' => "$dockerUrl/UpdateContainer?xmlTemplate=edit:" . omni_query($tpl['template'])]);
    $items[] = [
      'type' => 'container', 'id' => "container:$name", 'title' => $name,
      'subtitle' => $ct['Image'], 'icon' => omni_container_icon((string)($tpl['icon'] ?? '')), 'url' => $url,
      'cid' => $ct['Id'], 'state' => $running ? 'running' : 'stopped', 'actions' => $actions,
    ] + ($stack ? ['stack' => $stack['project'], 'stackName' => $stack['name']] : []);
  }
  return $items;
}

function omni_vm_state(string $state): string {
  return match ($state) {
    'running' => 'running',
    'paused', 'pmsuspended', 'unknown' => 'paused',
    default => 'stopped',
  };
}

// Mirrors VMMachines.php.
function omni_vm_console(object $lv, $res, string $name, bool $running, bool $web, string $host, callable $autov): array {
  $protocol = $lv->domain_get_vmrc_protocol($res);
  $port = $lv->domain_get_vnc_port($res);
  if (!$web || !in_array($protocol, ['vnc', 'spice'], true)) return ['webConsole' => false, 'url' => ''];
  if (!$running) return ['webConsole' => $port != 0 || (bool)$lv->domain_get_vmrc_autoport($res), 'url' => ''];
  if ($port <= 0) return ['webConsole' => true, 'url' => ''];
  $url = $autov("/plugins/dynamix.vm.manager/$protocol.html", true) . '&autoconnect=true&host=' . urlencode($host);
  $url .= $protocol === 'spice'
    ? '&vmname=' . urlencode($name) . "&port=/wsproxy/$port/"
    : '&resize=scale&port=&path=/wsproxy/' . $lv->domain_get_ws_port($res) . '/';
  return ['webConsole' => true, 'url' => $url];
}

function omni_vm_list(object $lv, array $domainCfg, string $host, callable $autov): array {
  if (!$lv->enabled()) throw new RuntimeException('libvirt is not connected');
  $web = in_array($domainCfg['CONSOLE'] ?? 'web', ['web', 'both'], true);
  $vms = [];
  foreach ($lv->get_domains() ?: [] as $name) {
    $res = $lv->get_domain_by_name($name);
    $state = (string)$lv->domain_state_translate($lv->domain_get_info($res)['state']);
    $icon = (string)$lv->domain_get_icon_url($res);
    if (!str_ends_with($icon, '.png') && !str_starts_with($icon, 'icon-')) $icon = "fa-$icon";
    $vms[] = ['name' => $name, 'uuid' => (string)$lv->domain_get_uuid($res), 'state' => $state, 'icon' => $icon,
              'description' => (string)$lv->domain_get_description($res)]
      + omni_vm_console($lv, $res, $name, $state === 'running', $web, $host, $autov);
  }
  return $vms;
}

function omni_vms(array $vms, string $vmsUrl): array {
  $items = [];
  foreach ($vms as $vm) {
    $state = omni_vm_state($vm['state']);
    $vmAction = fn($id, $label, $cmd, $extra = []) => omni_action($id, $label, ['vm' => $cmd] + $extra);
    $forceStop = $vmAction('vmForceStop', 'forceStop', 'domain-destroy', ['confirm' => 'vmForceStopConfirm']);
    $actions = match ($state) {
      'running' => array_merge(
        $vm['url'] !== '' ? [omni_action('vmConsole', 'console', ['url' => $vm['url'], 'newTab' => true])] : [],
        [$vmAction('vmStop', 'stop', 'domain-stop', ['confirm' => 'vmStopConfirm']), $forceStop]),
      'paused' => [$vmAction('vmResume', 'resume', $vm['state'] === 'pmsuspended' ? 'domain-pmwakeup' : 'domain-resume'), $forceStop],
      default => array_merge([$vmAction('vmStart', 'start', 'domain-start')],
        $vm['webConsole'] ? [$vmAction('vmStartConsole', 'startConsole', 'domain-start-console', ['msg' => 'vmStart'])] : []),
    };
    $actions[] = omni_action('vmEdit', 'edit', ['url' => "$vmsUrl/UpdateVM?uuid=" . omni_query($vm['uuid'])]);
    $items[] = [
      'type' => 'vm', 'id' => "vm:{$vm['name']}", 'title' => $vm['name'],
      'subtitle' => $vm['description'] !== '' ? $vm['description'] : omni_t('vm'), 'icon' => $vm['icon'],
      'uuid' => $vm['uuid'], 'state' => $state, 'actions' => $actions,
    ];
  }
  return $items;
}

function omni_shares(array $shares, string $sharesUrl): array {
  $items = [];
  foreach ($shares as $name => $s) {
    $name = (string)($s['name'] ?? $name);
    $items[] = [
      'type' => 'share', 'id' => "share:$name", 'title' => $name,
      'subtitle' => implode(' · ', array_filter([($s['comment'] ?? '') !== '' ? $s['comment'] : omni_t('share'),
        isset($s['free']) ? omni_t('free', omni_size((float)$s['free'])) : ''])),
      'icon' => 'fa-folder-o',
      'url' => "$sharesUrl/Share?name=" . omni_query($name),
      'actions' => [omni_action('open', 'open'), omni_action('browse', 'browse', ['url' => "$sharesUrl/Browse?dir=" . omni_query("/mnt/user/$name")])],
    ];
  }
  return $items;
}

function omni_disk_shown(string $name, array $d, array $pools): bool {
  $status = $d['status'] ?? '';
  return match ($d['type'] ?? '') {
    'Parity' => $status !== 'DISK_NP_DSBL' && $status !== 'DISK_NP',
    'Data' => $status !== 'DISK_NP',
    'Cache' => in_array($name, $pools, true),
    'Flash', 'Boot' => true,
    default => false,
  };
}

function omni_disk_space(array $d, bool $mounted): string {
  if ($mounted && isset($d['fsFree']) && (float)($d['fsSize'] ?? 0) > 0) return omni_t('freeOf', omni_size((float)($d['fsFree'] ?? 0)), omni_size((float)$d['fsSize']));
  return (float)($d['size'] ?? 0) > 0 ? omni_size((float)$d['size']) : '';
}

function omni_disks(array $disks, array $pools, string $mainUrl, string $bootPage = 'Boot'): array {
  $items = [];
  foreach ($disks as $name => $d) {
    $name = (string)($d['name'] ?? $name);
    if (!omni_disk_shown($name, $d, $pools)) continue;
    $type = $d['type'];
    $boot = in_array($type, ['Flash', 'Boot'], true);
    $mounted = ($d['fsStatus'] ?? '') === 'Mounted';
    $kind = omni_t(match ($type) { 'Parity' => 'parityDisk', 'Data' => 'dataDisk', 'Cache' => 'pool', default => 'bootDevice' });
    $id = $type === 'Cache' ? '' : (string)($d['id'] ?? '');
    $space = omni_disk_space($d, $mounted);
    $url = "$mainUrl/" . ($boot ? $bootPage : 'Device') . '?name=' . omni_query($name);
    $actions = [omni_action('open', 'open')];
    $mount = (string)($d['fsMountpoint'] ?? '');
    if ($type !== 'Parity' && $mounted && $mount !== '')
      $actions[] = omni_action('browse', 'browse', ['url' => "$mainUrl/Browse?dir=" . omni_query($mount)]);
    $items[] = [
      'type' => 'disk', 'id' => "disk:$name", 'title' => omni_translate_text(ucfirst(preg_replace('/(\d+)$/', ' $1', $name))),
      'subtitle' => implode(' · ', array_filter([$kind, $space, $id])), 'icon' => $boot ? 'fa-usb' : 'fa-hdd-o',
      'url' => $url, 'actions' => $actions,
    ];
  }
  return $items;
}

function omni_users(array $users, string $usersUrl): array {
  $items = [];
  foreach ($users as $name => $u) {
    $name = (string)($u['name'] ?? $name);
    $items[] = [
      'type' => 'user', 'id' => "user:$name", 'title' => $name,
      'subtitle' => ($u['desc'] ?? '') !== '' ? $u['desc'] : omni_t('user'), 'icon' => 'fa-user',
      'url' => "$usersUrl/UserEdit?name=" . omni_query($name), 'actions' => [omni_action('open', 'open')],
    ];
  }
  return $items;
}
