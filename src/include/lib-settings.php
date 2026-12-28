<?php
const OMNI_LISTS = ['favorites', 'recent'];

function omni_list_order(array $cfg): array {
  $order = array_values(array_unique(array_intersect(array_map('trim', explode(',', (string)($cfg['ORDER'] ?? ''))), OMNI_LISTS)));
  return array_merge($order, array_values(array_diff(OMNI_LISTS, $order)));
}

function omni_list_shown(array $cfg, string $list): bool {
  return ($cfg[strtoupper($list)] ?? '') !== 'no';
}

function omni_touch_button(array $cfg): bool {
  return ($cfg['TOUCH_BUTTON'] ?? '') !== 'no';
}

function omni_blur(array $cfg): bool {
  return ($cfg['BLUR'] ?? '') !== 'no';
}

function omni_replace_search(array $cfg): bool {
  return ($cfg['REPLACE_SEARCH'] ?? '') === 'yes';
}

function omni_defaults(): array {
  return parse_ini_file(__DIR__ . '/../default.cfg') ?: [];
}
