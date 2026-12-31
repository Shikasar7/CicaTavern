package app.cicatavern;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;

/**
 * The phone's own IPv4 addresses, for 多端同步 (server/sync/channel.mjs networksFrom): the embedded Node may not list the
 * network interfaces, Java may. Kept in a file in the form of Node's os.networkInterfaces(); which of them are a local
 * network is decided there. Plain Java: no Android class, so it also runs on a computer.
 */
final class LocalNetworks {
    static final String FILE = "networks.json";

    private LocalNetworks() {}

    /** {"wlan0":[{"family":"IPv4","address":"192.168.1.20","netmask":"255.255.255.0","internal":false}]} */
    static String list() throws SocketException {
        StringBuilder json = new StringBuilder("{");
        java.util.Enumeration<NetworkInterface> all = NetworkInterface.getNetworkInterfaces();
        if (all == null) return "{}";
        for (NetworkInterface one : Collections.list(all)) {
            StringBuilder addresses = new StringBuilder();
            try {
                if (!one.isUp() || one.isLoopback()) continue;
                for (InterfaceAddress each : one.getInterfaceAddresses()) {
                    if (!(each.getAddress() instanceof Inet4Address)) continue;
                    if (addresses.length() > 0) addresses.append(',');
                    addresses.append("{\"family\":\"IPv4\",\"address\":\"").append(each.getAddress().getHostAddress())
                        .append("\",\"netmask\":\"").append(netmask(each.getNetworkPrefixLength())).append("\",\"internal\":false}");
                }
            } catch (SocketException gone) {
                continue; // Went away while it was looked at.
            }
            if (addresses.length() == 0) continue;
            if (json.length() > 1) json.append(',');
            json.append('"').append(one.getName().replaceAll("[^\\w.:-]", "_")).append("\":[").append(addresses).append(']');
        }
        return json.append('}').toString();
    }

    static String netmask(int prefix) {
        int mask = prefix <= 0 ? 0 : prefix >= 32 ? -1 : -1 << (32 - prefix);
        return (mask >>> 24) + "." + (mask >>> 16 & 255) + "." + (mask >>> 8 & 255) + "." + (mask & 255);
    }

    /** The list as it is now into `file`, when it differs from what is there; replaced whole, as the server may be reading it. */
    static synchronized void save(File file) {
        try {
            byte[] now = list().getBytes(StandardCharsets.UTF_8);
            if (file.length() == now.length) {
                byte[] before = new byte[now.length];
                try (InputStream in = new FileInputStream(file)) {
                    if (in.read(before) == before.length && Arrays.equals(before, now)) return;
                }
            }
            File fresh = new File(file.getPath() + ".new");
            try (OutputStream out = new FileOutputStream(fresh)) {
                out.write(now);
            }
            if (!fresh.renameTo(file)) fresh.delete();
        } catch (IOException | RuntimeException error) {
            // None to be had: the server guesses.
            file.delete();
        }
    }
}
