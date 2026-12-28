<?php
// Compose Manager has two pages, and its settings enable one of them.
function omni_compose_url(array $site, array $tree, callable $enabled): string {
  foreach (['Compose', 'compose.manager'] as $page)
    if (isset($site[$page], $tree[$page]) && $enabled($site[$page])) return $tree[$page]['url'];
  return '';
}

// The page of the original Compose Manager uses Unraid's switch script but does not load it: opened without the Docker page,
// it stops with an error and does not save a change of Auto Start.
function omni_compose_needs_switch(array $page): bool {
  return ($page['name'] ?? '') === 'compose.manager' && !str_contains((string)($page['text'] ?? ''), 'jquery.switchbutton.js');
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
