<?php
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
