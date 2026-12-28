<?php
// These pages need a parameter, such as the user's name.
const OMNI_SETTING_SKIP = ['UserEdit'];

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
