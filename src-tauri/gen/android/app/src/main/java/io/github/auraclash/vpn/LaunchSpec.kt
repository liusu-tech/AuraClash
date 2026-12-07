package io.github.auraclash.vpn

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * 一次连接要用到的全部参数。界面进程写，:vpn 进程读。
 * 界面被系统清掉、开机自启、系统“始终开启 VPN”时，服务只靠这份文件就能连上。
 */
class LaunchSpec(
    val home: String,
    val config: String,
    val controllerPort: Int,
    val auraPort: Int,
    val secret: String,
    val mtu: Int,
    val ipv6: Boolean,
    /** all 全部应用；only 只代理选中的；except 除了选中的 */
    val appsMode: String,
    val apps: Set<String>,
    /** 通知里显示的节点名 */
    val title: String,
    /** 防漏锁死开关：故障/超额/退出时保留 TUN 黑洞阻断本地网络 */
    val strictLock: Boolean = false,
    /** 到期与日流量配额守卫参数，由内核独立校验 */
    val limits: JSONObject?,
) {
    companion object {
        private fun file(context: Context) = File(context.filesDir, "vpn/launch.json")

        fun load(context: Context): LaunchSpec? = try {
            val j = JSONObject(file(context).readText())
            LaunchSpec(
                home = j.getString("home"),
                config = j.getString("config"),
                controllerPort = j.getInt("controllerPort"),
                auraPort = j.getInt("auraPort"),
                secret = j.getString("secret"),
                mtu = j.optInt("mtu", 9000),
                ipv6 = j.optBoolean("ipv6", false),
                appsMode = j.optString("appsMode", "all"),
                apps = strings(j.optJSONArray("apps")),
                title = j.optString("title", ""),
                strictLock = j.optBoolean("strictLock", false),
                limits = j.optJSONObject("limits"),
            )
        } catch (_: Exception) {
            null
        }

        /** 先写临时文件再改名，写到一半被杀也不会留下半份 */
        fun save(context: Context, json: String) {
            JSONObject(json)
            writeAtomic(context, json)
        }

        /** 仅更新已保存连接参数中的配额与到期限制 */
        fun updateLimits(context: Context, limitsJson: String): Boolean {
            val target = file(context)
            if (!target.isFile) return false
            val root = runCatching { JSONObject(target.readText()) }.getOrNull() ?: return false
            root.put("limits", JSONObject(limitsJson))
            writeAtomic(context, root.toString())
            return true
        }

        private fun writeAtomic(context: Context, content: String) {
            val target = file(context)
            target.parentFile?.mkdirs()
            val temp = File(target.path + ".tmp")
            temp.writeText(content)
            if (!temp.renameTo(target)) {
                // 部分文件系统覆盖目标前需显式删除旧文件
                target.delete()
                if (!temp.renameTo(target)) throw IOException("保存连接参数失败")
            }
        }

        private fun strings(list: JSONArray?): Set<String> =
            (0 until (list?.length() ?: 0)).map { list!!.getString(it) }.toSet()
    }
}

