// @ts-check
// Only the application shell can provide network state. Do not infer it from
// addresses, the SSID or browser claims. A stale mobile signal is not permission.
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'

export async function networkSignal(root, now = Date.now()) {
  try {
    const { wifi, metered, at } = JSON.parse(await readFile(path.join(root, 'network.json'), 'utf8'))
    if (typeof wifi === 'boolean' && typeof metered === 'boolean' && Number.isSafeInteger(at) &&
        now >= at && now - at < 90000) return { wifi, metered }
  } catch {
    // No native monitor, or an interrupted write. Only an explicit download can proceed.
  }
  return { wifi: false, metered: true }
}

// Query Windows only for an actual automatic download. No startup process,
// network requests, credentials, interface names or execution-policy changes.
const profile = [
  '$ErrorActionPreference = "Stop"',
  '$p = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]::GetInternetConnectionProfile()',
  'if ($null -eq $p) { exit 1 }',
  '$c = $p.GetConnectionCost()',
  '$limited = $c.NetworkCostType.ToString() -ne "Unrestricted" -or $c.Roaming -or $c.OverDataLimit -or $c.ApproachingDataLimit',
  'Write-Output ([int]$p.IsWlanConnectionProfile * 2 + [int]$limited)',
].join('\n')

export function windowsNetwork() {
  const folder = process.env.SystemRoot
  if (!folder || !path.isAbsolute(folder)) return { wifi: false, metered: true }
  return new Promise(resolve => {
    const exe = path.join(folder, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', profile], { timeout: 5000, windowsHide: true }, (error, output) => {
      const flags = !error && /^[0-3]$/.test(output.trim()) ? Number(output) : 1
      resolve({ wifi: Boolean(flags & 2), metered: Boolean(flags & 1) })
    })
  })
}
