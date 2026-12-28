<?php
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
