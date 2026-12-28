<?php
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
