<?php
// On an Unraid server only: checks that the Unraid functions, methods, pages and endpoints Omnisearch uses exist.
$docroot = '/usr/local/emhttp';
if (!is_file("$docroot/webGui/include/Helpers.php")) { echo "Not an Unraid server: skipped\n"; exit(0); }
require_once "$docroot/webGui/include/Helpers.php";
require_once "$docroot/webGui/include/PageBuilder.php";
require_once "$docroot/plugins/dynamix.vm.manager/include/libvirt.php";

$missing = [];
$translations = (string)@file_get_contents("$docroot/webGui/include/Translations.php");
if (!str_contains($translations, 'function parse_plugin(')) $missing[] = 'function parse_plugin()';
foreach (['parse_plugin_cfg', 'pools_filter', '_var', 'autov', 'build_pages', 'page_enabled', 'get_ini_key', 'get_file_key'] as $fn)
  if (!function_exists($fn)) $missing[] = "function $fn()";
foreach (['enabled', 'get_domains', 'get_domain_by_name', 'domain_get_info', 'domain_state_translate', 'domain_get_icon_url',
          'domain_get_uuid', 'domain_get_description', 'domain_get_vmrc_protocol', 'domain_get_vnc_port',
          'domain_get_vmrc_autoport', 'domain_get_ws_port'] as $m)
  if (!method_exists('Libvirt', $m)) $missing[] = "Libvirt::$m()";
$dockerClient = (string)@file_get_contents("$docroot/plugins/dynamix.docker.manager/include/DockerClient.php");
$linkCode = fn($key, $field) => "\$tmp['$key'] = \$tmp['$key'] ?? \$this->getTemplateValue(\$image, '$field')";
foreach (['public function getTemplateValue($Repository, $field,', $linkCode('registry', 'Registry'), $linkCode('Support', 'Support'),
          $linkCode('Project', 'Project'), $linkCode('DonateLink', 'DonateLink'), $linkCode('ReadMe', 'ReadMe')] as $code)
  if (!str_contains($dockerClient, $code)) $missing[] = "DockerClient.php: $code";
$files = [
  'webGui/include/Translations.php', 'webGui/include/DefaultPageLayout/evalContent.php',
  'plugins/dynamix.docker.manager/include/DockerClient.php', 'plugins/dynamix.docker.manager/include/Events.php',
  'plugins/dynamix.vm.manager/include/libvirt_helpers.php', 'plugins/dynamix.vm.manager/include/VMajax.php',
  'webGui/javascript/jquery.switchbutton.js', 'webGui/styles/jquery.switchbutton.css', 'plugins/dynamix.vm.manager/vnc.html', 'plugins/dynamix.vm.manager/spice.html', 'webGui/include/OpenTerminal.php',
];
foreach ($files as $f) if (!is_file("$docroot/$f")) $missing[] = $f;
foreach (['Main', 'Device', 'Browse', 'Shares', 'Share', 'UserEdit', 'UpdateVM', 'UpdateContainer'] as $p)
  if (!glob("$docroot/plugins/*/$p.page")) $missing[] = "$p.page";
if (!glob("$docroot/plugins/*/Boot.page") && !glob("$docroot/plugins/*/Flash.page")) $missing[] = 'Boot.page or Flash.page';
$search = (string)@file_get_contents("$docroot/plugins/dynamix.gui.search/gui_search.page");
foreach (['function gui_search()', ".nav-item.gui_search'"] as $part) if (!str_contains($search, $part)) $missing[] = "gui_search.page $part";
$vmajax = (string)@file_get_contents("$docroot/plugins/dynamix.vm.manager/include/VMajax.php");
foreach (['domain-start', 'domain-start-console', 'domain-stop', 'domain-destroy', 'domain-resume', 'domain-pmwakeup'] as $cmd)
  if (!str_contains($vmajax, "case '$cmd':")) $missing[] = "VMajax.php $cmd";

$version = @parse_ini_file('/etc/unraid-version')['version'] ?? '?';
echo $missing ? "FAIL Unraid $version lacks: " . implode(', ', $missing) . "\n" : "PASS Unraid $version has every function, page and command Omnisearch uses\n";
exit($missing ? 1 : 0);
