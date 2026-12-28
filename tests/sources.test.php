<?php
$dir = sys_get_temp_dir() . '/omnisearch-sources-' . getmypid();
@mkdir($dir);
$root = dirname(__DIR__);
$en = json_decode(file_get_contents("$root/translations/en_US.json"), true);
$english = array_merge(...array_values(array_diff_key($en, ['help' => 1])));
file_put_contents("$dir/strings.json", json_encode($english));
define('OMNI_STRINGS', "$dir/strings.json");
require "$root/src/include/lib-sources.php";
require "$root/src/include/lib-favorites.php";

$pass = 0; $fail = 0;
function ok(bool $cond, string $msg): void { global $pass, $fail; $cond ? $pass++ : $fail++; echo ($cond ? 'PASS ' : 'FAIL ') . "$msg\n"; }
function eq($a, $b, string $msg): void { ok($a === $b, "$msg: " . json_encode($a, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)); }
$ids = fn(array $item) => array_column($item['actions'], 'id');
$act = fn(array $item, string $id) => current(array_filter($item['actions'], fn($a) => $a['id'] === $id));
$all = [];

echo "# pages\n";
$menuOf = ['Settings' => 'Tasks', 'Docker' => 'Tasks', 'SMB' => 'Settings', 'SMBExtras' => 'SMB', 'Omni' => 'Buttons', 'Loop' => 'Loop', 'Hidden' => 'Settings'];
$tree = omni_page_tree($menuOf);
eq($tree['SMBExtras'], ['url' => '/Settings/SMBExtras', 'root' => 'Settings', 'parent' => 'SMB'], 'nested page');
ok(!isset($tree['Omni']) && !isset($tree['Loop']), 'no tab above it: left out');
$site = ['Settings' => [], 'Docker' => [], 'SMB' => ['Title' => 'SMB'], 'SMBExtras' => ['Title' => 'SMB Extras'], 'Hidden' => ['Title' => 'Hidden', 'Cond' => 'false']];
$pages = omni_pages($site, $tree, fn($p) => ($p['Cond'] ?? '') !== 'false');
eq(array_column($pages, 'id'), ['page:Settings', 'page:Docker', 'page:SMB', 'page:SMBExtras'], 'a page whose Cond is false is left out');
eq(array_column($pages, 'subtitle'), ['Tab', 'Tab', 'Settings', 'SMB'], 'subtitles');
eq(omni_page_url($tree, 'SMB', '/x') . ' ' . omni_page_url($tree, 'Users', '/Users'), '/Settings/SMB /Users', 'page url, with a default');
$all = array_merge($all, $pages);
@mkdir("$dir/plugins/x/images", 0777, true); touch("$dir/plugins/x/images/x.png");
$iconSite = ['Settings' => [], 'SMB' => ['Title' => 'SMB', 'Icon' => 'icon-windows'], 'SMBExtras' => ['Title' => 'SMB Extras'],
  'Docker' => ['Icon' => 'x.png', 'root' => "$dir/plugins/x"], 'Hidden' => ['Title' => 'Plain', 'Icon' => 'cog']];
$icons = array_column(omni_pages($iconSite, $tree, fn() => true, $dir), 'icon', 'id');
eq($icons, ['page:Settings' => 'fa-cog', 'page:SMB' => 'icon-windows', 'page:SMBExtras' => 'icon-windows', 'page:Docker' => '/plugins/x/images/x.png', 'page:Hidden' => 'fa-cog'],
  "icons: the tab's, the page's own, the parent's, a plugin image, a bare Font Awesome name");
eq(omni_page_icon('missing.png', 'plugins/x', $dir) . '|' . omni_page_icon('<img>', '', $dir), '|', 'a missing image or markup gives no icon');
eq([omni_size(7667187712), omni_size(544231952), omni_size(12469464), omni_size(0.5)], ['7.85 TB', '557 GB', '12.8 GB', '512 B'], 'sizes, decimal as in the webGui');
eq([omni_size(999.6 / 1.024), omni_size(99.96e6 / 1.024), omni_size(9.996e6 / 1.024)], ['1.00 MB', '100 GB', '10.0 GB'], 'a value that rounds up takes the next unit or one digit less');

$ini = fn($key, $default) => $key === "\$display['users']" ? 'UserPreferences' : $default;
$file = fn($file, $default) => explode('=', $default)[1];
eq(array_map(fn($m) => omni_menu(['Menu' => $m], $ini, $file), ["Settings:3", "\$display['users'] Tasks:3", "\$display['other'] Tasks:3", '/boot/x.cfg key=Tools', '', 'A B']),
   ['Settings', 'UserPreferences', 'Tasks', 'Tools', '', 'A'], 'Menu=: a plain menu, a $ key or its default, an ini file key, none, the first of two');

echo "# settings\n";
$text = <<<'PAGE'
_(Enable Docker)_:
: <select>
_(Docker Stop Timeout)_ (_(seconds)_):
: <input>
_(Included disk(s))_:
: <input>
_(Read/Write mode)_:
: <input>
_(IPv4 network on interface)_ <?=$network?> (_(optional)_):
: <input>
_(Temperature threshold)_ (&deg;<?=_var($display, 'unit', 'C')?>):
: <input>
_(Theme)_: <!--search:dark|light-->
: <select>
_(Secret)_: <!-- do not index -->
: <input>
<!--
_(Not used)_:
: <input>
-->
_(Enable Docker)_:
: <span>
_(This is a sentence.)_
_(Max)_ (_(limit)_ <?=$x?>):
: <input>
_(Count <?=$n?>)_:
: <input>
_(Size (in <?=$unit?>))_:
: <input>
PAGE;
$text .= "\n_(Gr\xf6\xdfe)_:\n: <input>\n_(" . str_repeat('Long / ', 40) . ")_:\n: <input>";
$setTree = omni_page_tree(['Settings' => 'Tasks', 'Other' => 'Settings', 'DockerSettings' => 'Other', 'Tab' => 'DockerSettings', 'Off' => 'Settings', 'UserEdit' => 'Settings']);
$setSite = ['Other' => ['Title' => 'System', 'Type' => 'menu'], 'DockerSettings' => ['Title' => 'Docker', 'text' => $text],
  'Tab' => ['Title' => '_(Interface)_ eth0', 'text' => "_(MTU)_:\n: <input>"], 'Off' => ['Title' => 'Off', 'Cond' => 'false', 'text' => "_(Hidden)_:\n: x"],
  'UserEdit' => ['Title' => 'Edit User', 'text' => "_(Password)_:\n: x"], 'Template' => ['Title' => 'No menu', 'text' => "_(Lost)_:\n: x"]];
$settings = omni_settings($setSite, $setTree, fn($p) => ($p['Cond'] ?? '') !== 'false');
eq(array_column($settings, 'title'), ['Enable Docker', 'Docker Stop Timeout (seconds)', 'Included disk(s)', 'Read/Write mode', 'Theme', 'Größe', trim(str_repeat('Long / ', 40)), 'IPv4 network on interface', 'Temperature threshold', 'Max', 'Count', 'Size', 'MTU'],
  'names: once each, cut at PHP without open brackets; Latin-1 text; no comments, sentences, disabled pages, or pages that need a parameter');
eq([$settings[0]['subtitle'], end($settings)['subtitle']], ['Docker', 'Docker › Interface eth0'], 'subtitle: the page, after its parent page but not after a menu');
eq([$settings[1]['id'], $settings[1]['url']], ['setting:DockerSettings:Docker Stop Timeout (seconds)', '/Settings/DockerSettings#omnisearch=Docker%20Stop%20Timeout%20%28seconds%29'], 'id and link');
$byTitle = array_column($settings, null, 'title');
eq($byTitle['IPv4 network on interface']['url'], '/Settings/DockerSettings#omnisearch=IPv4%20network%20on%20interface*', 'the link says that the name is cut');
eq(array_filter(array_column($settings, 'id'), fn($id) => !omni_fav_valid($id)), [], 'favorites accept every id, also of a long name with slashes');
eq(array_unique(array_column($settings, 'page')), [0 => 'page:DockerSettings', 12 => 'page:Tab'], 'the page of each setting');
eq($settings[3]['id'], 'setting:DockerSettings:Read-Write mode', 'no slash in the id: favorites do not accept it');
eq($byTitle['Theme']['keywords'], 'dark light', 'keywords from a search comment');
eq($byTitle['Größe']['url'], '/Settings/DockerSettings#omnisearch=' . rawurlencode('Größe') . '|' . rawurlencode("Gr\u{FFFD}\u{FFFD}e"), 'Latin-1: the link also has the text that a browser shows');
$same = fn($text) => array_column(omni_settings(['Tab' => ['Title' => 'T', 'text' => $text]], $setTree, fn() => true), 'url');
eq([$same("_(Count <?=\$n?>)_:\n: x\n_(Count)_:\n: x"), $same("_(Count)_:\n: x\n_(Count <?=\$n?>)_:\n: x")],
   [['/Settings/Tab#omnisearch=Count'], ['/Settings/Tab#omnisearch=Count']], 'a full name goes before the same name cut at PHP');
$names = fn($text) => array_column(omni_settings(['Tab' => ['Title' => 'T', 'text' => $text]], $setTree, fn() => true), 'title');
eq($names("_(R&amp;D)_:\n: x\n_(Use <b>SSL</b>)_:\n: x\n_(Two   wide\tgaps)_:\n: x\n \t_(Indented)_:\n: x\n_(<br>)_:\n: x\n_(2 * 3)_:\n: x"),
  ['R&D', 'Use SSL', 'Two wide gaps', 'Indented', '2 * 3'], 'names are the text on the page; one without text is left out');
eq(omni_english_text('**Bold** and *italic*, 2 * 3'), 'Bold and italic, 2 * 3', 'no marks for bold and italic');
eq(omni_settings(['B' => ['Title' => 'B', 'text' => "_(Port)_:\n: x"]], ['B' => ['url' => '/x/B', 'root' => 'x', 'parent' => 'Buttons']], fn() => true), [], 'no settings of a page that the search does not list');
$all = array_merge($all, $settings);

echo "# containers\n";
$cts = omni_containers(
  [['Name' => 'plex', 'Running' => true, 'Image' => 'plexinc/pms', 'Id' => 'abc'], ['Name' => 'old', 'Running' => false, 'Image' => 'x', 'Id' => 'def']],
  ['plex' => ['url' => 'http://tower:32400/web', 'icon' => '/icons/plex.png', 'shell' => 'bash'], 'old' => ['url' => 'javascript:alert(1)']]);
eq($ids($cts[0]), ['webui', 'logs', 'console', 'stop'], 'running container actions');
eq($ids($cts[1]), ['logs', 'start'], 'stopped container actions');
eq($act($cts[0], 'console')['terminal'], ['docker', 'plex', 'bash'], 'console opens a terminal with the shell');
eq([$act($cts[0], 'stop')['docker'], $act($cts[0], 'stop')['confirm']], ['stop', 'stopConfirm'], 'stop asks first');
eq($cts[1]['url'], '', 'a WebUI that is not http(s) is dropped');
$icons = ['own' => ['icon' => '/state/plugins/dynamix.docker.manager/images/own-icon.png'], 'none' => ['icon' => '/plugins/dynamix.docker.manager/images/question.png'], 'empty' => ['icon' => '']];
eq(array_column(omni_containers(array_map(fn($n) => ['Name' => $n, 'Image' => 'x', 'Id' => '1'], ['own', 'none', 'empty', 'unknown']), $icons), 'icon'),
  ['/state/plugins/dynamix.docker.manager/images/own-icon.png', 'icon-docker', 'icon-docker', 'icon-docker'], 'the Docker icon in place of the question mark of Unraid');
$evil = omni_containers([['Name' => 'x', 'Running' => true, 'Image' => 'x', 'Id' => '1']], ['x' => ['shell' => 'sh; rm -rf /']]);
eq($act($evil[0], 'console')['terminal'][2], 'sh', 'a shell that is not a plain command name is replaced by sh');
$tpl = '/boot/config/plugins/dockerMan/templates-user/my-plex app.xml';
$ct = fn($name) => ['Name' => $name, 'Running' => false, 'Image' => 'x', 'Id' => '1'];
$edit = omni_containers([$ct('plex'), $ct('other')], ['plex' => ['template' => $tpl], 'other' => ['template' => false]], '/Docker');
eq($act($edit[0], 'edit')['url'], '/Docker/UpdateContainer?xmlTemplate=edit:/boot/config/plugins/dockerMan/templates-user/my-plex%20app.xml', 'edit opens the template');
eq($ids($edit[1]), ['logs', 'start'], 'no template: no edit');

$root2 = "$dir/projects"; $far = "$dir/far"; $shared = "$dir/shared";
foreach (['Immich', 'oauth2-proxy', 'far', 'a', 'b'] as $f) mkdir("$root2/$f", 0777, true);
file_put_contents("$root2/oauth2-proxy/name", "OAuth & proxy\n");
file_put_contents("$root2/far/indirect", "$far/\n");
file_put_contents("$root2/a/indirect", $shared); file_put_contents("$root2/b/indirect", $shared);
$raw = fn($name, $wd) => ['Names' => ["/$name"], 'Labels' => $wd === null ? [] : ['com.docker.compose.project' => "p-$name", 'com.docker.compose.project.working_dir' => $wd]];
$compose = omni_compose_containers([$raw('immich', "$root2/Immich"), $raw('oauth', "$root2/oauth2-proxy"), $raw('far', $far),
  $raw('shared', $shared), $raw('cli', '/root/x'), $raw('plain', null)], omni_compose_folders($root2));
$stack = fn($project, $name, $folder) => ['project' => $project, 'name' => $name, 'folder' => $folder];
eq($compose, ['immich' => $stack('p-immich', 'Immich', 'Immich'), 'oauth' => $stack('p-oauth', 'OAuth & proxy', 'oauth2-proxy'), 'far' => $stack('p-far', 'far', 'far'),
  'shared' => $stack('p-shared', 'p-shared', null), 'cli' => $stack('p-cli', 'p-cli', null)],
  'folder and name from the working directory; the project name and no folder for ambiguous and unknown stacks');
// "1" sorts before its target and "z" after it.
foreach (['1', 'one', 'two', 'z', 'self'] as $f) mkdir("$dir/claimed/$f", 0777, true);
foreach (['1' => 'one', 'z' => 'two', 'self' => 'self'] as $f => $to) file_put_contents("$dir/claimed/$f/indirect", "$dir/claimed/$to");
$claimed = omni_compose_folders("$dir/claimed");
eq([$claimed["$dir/claimed/one"], $claimed["$dir/claimed/two"]], [null, null], "an indirect to another stack's folder is ambiguous in either order");
eq($claimed["$dir/claimed/self"]['folder'], 'self', 'an indirect to its own folder is not');
$comp = omni_containers([$ct('oauth'), $ct('plain')], ['oauth' => ['template' => $tpl]], '/Docker', '/Docker/compose.manager', $compose);
eq($ids($comp[0]), ['logs', 'start', 'editCompose', 'editEnv'], 'compose container actions: no edit, also with a template');
eq($act($comp[0], 'editEnv')['url'], '/Docker/compose.manager#omni-compose&folder=oauth2-proxy&name=OAuth+%26+proxy&file=env', 'the link names the stack and the file');
eq($ids(omni_containers([$ct('oauth')], [], '/Docker', '', $compose)[0]), ['logs', 'start'], 'no Compose page: no compose edit');
$dockge = omni_containers([$ct('cli')], ['cli' => ['template' => $tpl]], '/Docker', '/Docker/compose.manager', $compose)[0];
eq([$ids($dockge), $dockge['stackName']], [['logs', 'start', 'edit'], 'p-cli'], 'a stack that Compose Manager does not have: a name, no compose edit');
eq([$comp[0]['stack'], $comp[0]['stackName'], isset($comp[1]['stack'])], ['p-oauth', 'OAuth & proxy', false], 'only containers of a stack have one');
$cSite = ['Compose' => ['name' => 'Compose'], 'compose.manager' => ['name' => 'compose.manager']];
$cTree = omni_page_tree(['Docker' => 'Tasks', 'Compose' => 'Tasks', 'compose.manager' => 'Docker']);
$cUrl = fn(array $on) => omni_compose_url($cSite, $cTree, fn($p) => in_array($p['name'], $on, true));
eq([$cUrl(['Compose', 'compose.manager']), $cUrl(['Compose']), $cUrl(['compose.manager']), $cUrl([])], ['/Compose', '/Compose', '/Docker/compose.manager', ''],
  'Compose page: both, one disabled, the other disabled, neither enabled');
eq(omni_compose_url([], $cTree, fn() => true), '', 'Compose Manager not installed: no page');
$switch = fn($name, $text) => omni_compose_needs_switch(['name' => $name, 'text' => $text]);
eq([$switch('compose.manager', '<?php include "x";?>'), $switch('compose.manager', '<script src="/webGui/javascript/jquery.switchbutton.js">'), $switch('Docker', ''), omni_compose_needs_switch([])],
  [true, false, false, false], 'switch script: only for the Compose page that does not load it');
$status = "exec('/etc/rc.d/rc.docker status | grep -v %s')";
eq([omni_fast_cond("\$a && " . sprintf($status, '"not"') . ' && exec("b")'), omni_fast_cond(sprintf($status, 'not')), omni_fast_cond("exec('/etc/rc.d/rc.docker stop')")],
  ["\$a && is_file('/var/run/dockerd.pid') && exec(\"b\")", "is_file('/var/run/dockerd.pid')", "exec('/etc/rc.d/rc.docker stop')"], 'the slow Docker status command, and nothing else, becomes a file check');
$cRoot = '/boot/config/plugins/compose.manager/projects';
eq([omni_compose_root([]), omni_compose_root(['PROJECTS_FOLDER' => '']), omni_compose_root(['PROJECTS_FOLDER' => '/mnt/user/stacks/'])], [$cRoot, $cRoot, '/mnt/user/stacks'],
  'projects folder: not set, empty, set');
$all = array_merge($all, $cts, $edit, $comp);

echo "# VMs\n";
$vm = fn($name, $state, $url = '', $web = false) => ['name' => $name, 'uuid' => "uuid-$name", 'state' => $state, 'icon' => 'fa-windows', 'description' => '', 'url' => $url, 'webConsole' => $web];
$vms = omni_vms([$vm('Win 11 (Gaming)', 'running', '/vnc.html?v=1&path=/wsproxy/5700/', true), $vm('arch', 'shutoff', '', true),
                 $vm('paused', 'paused'), $vm('asleep', 'pmsuspended'), $vm('headless', 'running'), $vm('odd', 'unknown')], '/VMs');
eq($ids($vms[0]), ['vmConsole', 'vmStop', 'vmForceStop', 'vmEdit'], 'running VM actions');
eq($ids($vms[1]), ['vmStart', 'vmStartConsole', 'vmEdit'], 'stopped VM actions');
eq(array_column($vms[2]['actions'], 'vm'), ['domain-resume', 'domain-destroy'], 'paused VM: resume');
eq($act($vms[3], 'vmResume')['vm'], 'domain-pmwakeup', 'hibernated VM: wake up');
eq($ids($vms[4])[0], 'vmStop', 'no web console: no console action');
eq(array_column($vms, 'state'), ['running', 'stopped', 'paused', 'paused', 'running', 'paused'], 'states: one mapping for the state and the actions');
eq($ids($vms[5]), ['vmResume', 'vmForceStop', 'vmEdit'], 'unknown state: the actions of a paused VM, as in the VMs tab');

class FakeLibvirt {
  public function __construct(public array $doms, public bool $on = true) {}
  public function enabled() { return $this->on; }
  public function get_domains() { return array_keys($this->doms); }
  public function get_domain_by_name($n) { return $n; }
  public function domain_get_info($n) { return ['state' => $this->doms[$n]['state']]; }
  public function domain_state_translate($s) { return $s; }
  public function domain_get_icon_url($n) { return $this->doms[$n]['icon'] ?? 'linux.png'; }
  public function domain_get_uuid($n) { return "u-$n"; }
  public function domain_get_description($n) { return $this->doms[$n]['desc'] ?? null; }
  public function domain_get_vmrc_protocol($n) { return $this->doms[$n]['protocol'] ?? 'vnc'; }
  public function domain_get_vnc_port($n) { return $this->doms[$n]['port'] ?? 0; }
  public function domain_get_vmrc_autoport($n) { return $this->doms[$n]['autoport'] ?? false; }
  public function domain_get_ws_port($n) { return 5700; }
}
$autov = fn($file, $ret) => "$file?v=1";
$lv = new FakeLibvirt([
  'vnc on' => ['state' => 'running', 'port' => 5900, 'icon' => 'windows'],
  'spice on' => ['state' => 'running', 'port' => 5901, 'protocol' => 'spice', 'icon' => 'icon-arch'],
  'auto off' => ['state' => 'shutoff', 'port' => -1, 'desc' => 'Test'],
  'no port off' => ['state' => 'shutoff', 'port' => 0],
  'autoport off' => ['state' => 'shutoff', 'port' => 0, 'autoport' => true],
  'gpu on' => ['state' => 'running', 'protocol' => 'vga'],
]);
$list = array_column(omni_vm_list($lv, ['CONSOLE' => 'both'], 'tower:8080', $autov), null, 'name');
eq($list['vnc on']['url'], '/plugins/dynamix.vm.manager/vnc.html?v=1&autoconnect=true&host=tower%3A8080&resize=scale&port=&path=/wsproxy/5700/', 'VNC console link');
eq($list['spice on']['url'], '/plugins/dynamix.vm.manager/spice.html?v=1&autoconnect=true&host=tower%3A8080&vmname=spice+on&port=/wsproxy/5901/', 'SPICE console link');
eq([$list['auto off']['webConsole'], $list['auto off']['url'], $list['no port off']['webConsole'], $list['autoport off']['webConsole'], $list['gpu on']['webConsole']],
   [true, '', false, true, false], 'stopped: a console if the port is set or automatic; none for a passed-through GPU');
eq([$list['vnc on']['icon'], $list['spice on']['icon'], $list['auto off']['icon'], $list['auto off']['description'], $list['no port off']['description']],
   ['fa-windows', 'icon-arch', 'linux.png', 'Test', ''], 'icons and descriptions');
eq(array_column(omni_vm_list($lv, ['CONSOLE' => 'remote'], '', $autov), 'webConsole'), [false, false, false, false, false, false], 'console set to remote: no web console');
try { omni_vm_list(new FakeLibvirt([], false), [], '', $autov); $threw = false; } catch (RuntimeException $e) { $threw = true; }
ok($threw, 'libvirt not connected: the source fails');
eq([$vms[0]['id'], $act($vms[0], 'vmEdit')['url']], ['vm:Win 11 (Gaming)', '/VMs/UpdateVM?uuid=uuid-Win%2011%20%28Gaming%29'], 'id and edit link');
eq($act($vms[0], 'vmForceStop')['confirm'], 'vmForceStopConfirm', 'force stop asks first');
eq($vms[1]['subtitle'], 'Virtual machine', 'subtitle without a description');
$all = array_merge($all, $vms);

echo "# shares\n";
$shares = omni_shares(['Media' => ['name' => 'Media', 'comment' => 'Films', 'free' => '5199377664'], 'My Files' => ['name' => 'My Files', 'comment' => '']], '/Shares');
eq($shares[0]['subtitle'], 'Films · 5.32 TB free', 'share subtitle with free space');
eq([$shares[0]['url'], $act($shares[0], 'browse')['url']], ['/Shares/Share?name=Media', '/Shares/Browse?dir=/mnt/user/Media'], 'links');
eq([$shares[1]['url'], $shares[1]['subtitle']], ['/Shares/Share?name=My%20Files', 'Share'], 'name encoded; subtitle without a comment');
$all = array_merge($all, $shares);

echo "# disks and pools\n";
$disks = omni_disks([
  'parity' => ['name' => 'parity', 'type' => 'Parity', 'status' => 'DISK_OK', 'id' => 'WDC_1', 'size' => '13672382412'],
  'parity2' => ['name' => 'parity2', 'type' => 'Parity', 'status' => 'DISK_NP_DSBL', 'id' => ''],
  'disk1' => ['name' => 'disk1', 'type' => 'Data', 'status' => 'DISK_OK', 'id' => 'WDC_2', 'fsStatus' => 'Mounted', 'fsMountpoint' => '/mnt/disk1', 'fsSize' => '7667187712', 'fsFree' => '544231952', 'size' => '7814026532'],
  'disk2' => ['name' => 'disk2', 'type' => 'Data', 'status' => 'DISK_NP', 'id' => ''],
  'disk3' => ['name' => 'disk3', 'type' => 'Data', 'status' => 'DISK_OK', 'id' => 'WDC_3', 'fsStatus' => 'Unmountable'],
  'cache' => ['name' => 'cache', 'type' => 'Cache', 'status' => 'DISK_OK', 'id' => 'NVME_1', 'fsStatus' => 'Mounted', 'fsMountpoint' => '/mnt/cache'],
  'cache2' => ['name' => 'cache2', 'type' => 'Cache', 'status' => 'DISK_OK', 'id' => 'NVME_2'],
  'flash' => ['name' => 'flash', 'type' => 'Flash', 'status' => 'DISK_OK', 'id' => 'SanDisk', 'fsStatus' => 'Mounted', 'fsMountpoint' => '/boot'],
  'parity3' => ['name' => 'parity3', 'type' => 'Parity', 'status' => 'DISK_NP'],
  'odd' => ['name' => 'odd', 'type' => 'New', 'status' => 'DISK_OK'],
], ['cache'], '/Main');
eq(omni_disk_space(['fsSize' => '7667187712', 'size' => '7814026532'], true), '8.00 TB', 'mounted without fsFree: the device size, not "0 B free"');
$boot = omni_disks(['boot' => ['name' => 'boot', 'type' => 'Boot', 'status' => 'DISK_OK']], [], '/Main', 'Flash');
eq([$boot[0]['url'], $boot[0]['icon']], ['/Main/Flash?name=boot', 'fa-usb'], 'a Boot device, on a release whose boot page is Flash');
eq(array_column($disks, 'title'), ['Parity', 'Disk 1', 'Disk 3', 'Cache', 'Flash'], 'missing disks and pool members left out');
eq(array_column($disks, 'url'), ['/Main/Device?name=parity', '/Main/Device?name=disk1', '/Main/Device?name=disk3', '/Main/Device?name=cache', '/Main/Boot?name=flash'], 'links');
eq(array_map($ids, $disks), [['open'], ['open', 'browse'], ['open'], ['open', 'browse'], ['open', 'browse']], 'browse only when mounted, never parity');
eq([$disks[0]['subtitle'], $disks[1]['subtitle'], $disks[2]['subtitle'], $disks[3]['subtitle']],
   ['Parity disk · 14.0 TB · WDC_1', 'Data disk · 557 GB free of 7.85 TB · WDC_2', 'Data disk · WDC_3', 'Pool'], 'subtitles: free space when mounted, else the raw size');
$all = array_merge($all, $disks);

echo "# users\n";
$users = omni_users(['root' => ['name' => 'root', 'desc' => 'Console and webGui login account'], 'ann' => ['name' => 'ann', 'desc' => '']], '/Settings/Users');
eq([$users[1]['url'], $users[1]['subtitle']], ['/Settings/Users/UserEdit?name=ann', 'User'], 'link follows the Users page; subtitle');
$all = array_merge($all, $users);

echo "# strings\n";
$labels = array_merge(...array_map(fn($it) => array_column($it['actions'], 'label'), $all));
eq(array_values(array_diff($labels, $english)), [], 'every action label is an English string');
$needed = [];
foreach ($all as $it) foreach ($it['actions'] as $a) {
  if (isset($a['confirm'])) $needed[] = $a['confirm'];
  if (isset($a['docker']) || isset($a['vm'])) foreach (['Wait', 'Done', 'Failed'] as $s) $needed[] = ($a['msg'] ?? $a['id']) . $s;
}
foreach (array_keys(OMNI_SERVICES) as $type) $needed[] = "{$type}Unavailable";
eq(array_values(array_diff(array_unique($needed), array_keys($english))), [], 'every status, confirm and unavailable string exists');

exec('rm -rf ' . escapeshellarg($dir));
echo "\n$pass passed, $fail failed\n";
exit($fail ? 1 : 0);
