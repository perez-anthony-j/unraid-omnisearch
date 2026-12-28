<?php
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
