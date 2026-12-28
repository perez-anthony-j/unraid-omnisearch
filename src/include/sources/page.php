<?php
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
