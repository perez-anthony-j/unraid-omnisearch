<?php
defined('OMNI_STRINGS') || define('OMNI_STRINGS', __DIR__ . '/strings.json');

function omni_strings(): array {
  static $strings;
  if (!isset($strings)) {
    $strings = json_decode(@file_get_contents(OMNI_STRINGS) ?: '{}', true);
    if (!is_array($strings)) { error_log('omnisearch: cannot read ' . OMNI_STRINGS); $strings = []; }
  }
  return $strings;
}

// languages/<locale>/ belongs to the language pack: copy ours in only when the pack is installed.
function omni_install_language(string $docroot, string $locale, string $plugin = __DIR__ . '/..'): void {
  if (!preg_match('/^[a-z]{2,3}_[A-Z]{2}$/', $locale)) return;
  $src = "$plugin/languages/$locale/omnisearch.txt";
  $dst = "$docroot/languages/$locale/omnisearch.txt";
  if (!is_file($src) || (is_file($dst) && md5_file($src) === md5_file($dst))) return;
  if (@copy($src, $dst)) @unlink("$docroot/languages/$locale/omnisearch.dot");
}

// A plugin's language file can have a different name than its folder. The files left out are not lists of texts for pages,
// and Translations.php keeps a parsed copy of helptext.txt in a different format.
function omni_language_files(string $docroot, string $locale): array {
  if (!preg_match('/^[a-z]{2,3}_[A-Z]{2}$/', $locale)) return [];
  $names = array_map(fn($file) => basename($file, '.txt'), glob("$docroot/languages/$locale/*.txt") ?: []);
  return array_values(array_filter($names, fn($name) => !preg_match('/^(helptext|translations|javascript.*)$/', $name)));
}

// A page shows the texts of translations.txt ($global) and of the files that have the names in its URL. The texts of all files
// come after them, for a plugin that loads its own file on its page.
function omni_in_language_of(string $url, array $global, callable $build): mixed {
  global $language;
  $all = $language;
  $language = $global;
  try {
    foreach (array_filter(explode('/', $url)) as $name) parse_plugin($name);
    $language += $all;
    return $build();
  } finally { $language = $all; }
}

function omni_translate_text(string $english): string {
  return function_exists('_') ? html_entity_decode(strip_tags(_($english)), ENT_QUOTES | ENT_HTML5) : $english;
}

function omni_t(string $key, ...$args): string {
  $text = omni_translate_text(omni_strings()[$key] ?? $key);
  return preg_replace_callback('/%(\d)/', fn($m) => (string)($args[$m[1] - 1] ?? $m[0]), $text);
}

function omni_t_all(): array {
  return array_map(fn($key) => omni_t($key), array_combine(array_keys(omni_strings()), array_keys(omni_strings())));
}
