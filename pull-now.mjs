// 从网盘把备份拉回来的命令行入口。
//
// 为什么还要一个 CLI：面板得先有 DSH 才能开。**真出事的时候恰恰是 DSH 起不来**
// （插件坏了、profile 写废了、甚至整个 DSH 卸载重装）—— 那时候需要一条不依赖
// 界面的路。这个脚本只用 Node + 网络，能读到配置就能干活。
//
// 三种用法：
//   1) 看网盘上有哪些天
//        node pull-now.mjs --list
//
//   2) 拉一整天（五层全拉）
//        node pull-now.mjs --date 2026-11-28
//
//   3) 只拉某几层 / 某个文件
//        node pull-now.mjs --date 2026-11-28 --layers 会话,索引
//        node pull-now.mjs --date 2026-11-28 --file 索引/xxx.json
//
// 落点：<目标目录>\拉取\<日期>\ —— **不会覆盖现有备份**。
//
// 配置从哪来（按优先级，跟 backup-now.mjs 一致）：
//   1) 命令行 `--config <路径>`
//   2) 同目录 `backup-config.json`
//   3) 都没有 → 空对象，走 lib/host.js 的默认值（但网盘地址/令牌必须给，
//      否则连不上；用 --网盘地址 / --网盘令牌 临时传也行）
//
// 环境变量（可选）：
//   DSH_BACKUP_TARGET   覆盖 目标目录
//   DSH_NETDISK_ADDR    覆盖 网盘地址
//   DSH_NETDISK_TOKEN   覆盖 网盘令牌
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join, resolve } from 'node:path'
import { 列出远端日期, 拉取一天, 拉取一个文件 } from './lib/host.js'

const 这里 = dirname(fileURLToPath(import.meta.url))

/** 从命令行里取 `--名 值` 或 `--名=值`。 */
function 取参数(名) {
  const 参 = process.argv.slice(2)
  for (let i = 0; i < 参.length; i += 1) {
    if (参[i] === '--' + 名) return 参[i + 1]
    if (参[i].startsWith('--' + 名 + '=')) return 参[i].slice(名.length + 3)
  }
  return undefined
}

function 有开关(名) {
  return process.argv.slice(2).some((x) => x === '--' + 名)
}

/** 配置：命令行 → 同目录 json → 空（走默认）。读坏了要说清楚，别默默用默认值。 */
async function 读配置() {
  const 指定 = 取参数('config')
  const 候选 = 指定 !== undefined ? [resolve(指定)] : [join(这里, 'backup-config.json'), join(这里, 'backup-config.example.json')]
  for (const 路径 of 候选) {
    if (!existsSync(路径)) continue
    try {
      const 原文 = await readFile(路径, 'utf8')
      const 体 = JSON.parse(原文)
      if (体 !== null && typeof 体 === 'object' && !Array.isArray(体)) {
        return { 配置: 体, 来源: 路径 }
      }
      throw new Error('顶层不是个对象')
    } catch (错误) {
      throw new Error(`读配置失败（${路径}）：${String((错误 && 错误.message) || 错误)}`)
    }
  }
  return { 配置: {}, 来源: '(内置默认值)' }
}

/** 把配置补成拉取需要的形状，并套上环境变量 / 命令行覆盖。 */
function 归一(配置) {
  const 出 = { ...配置 }

  const 目标 = process.env.DSH_BACKUP_TARGET || 取参数('target')
  if (目标) 出.目标目录 = 目标
  if (!出.目标目录) {
    const 家 = process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh')
    出.目标目录 = join(家, 'backups')
  }

  const 地址 = process.env.DSH_NETDISK_ADDR || 取参数('网盘地址')
  if (地址) 出.网盘地址 = 地址
  const 令牌 = process.env.DSH_NETDISK_TOKEN || 取参数('网盘令牌')
  if (令牌) 出.网盘令牌 = 令牌

  if (!出.网盘地址) 出.网盘地址 = 'http://127.0.0.1:5244'
  if (!出.网盘根目录) 出.网盘根目录 = '百度网盘'
  if (!出.网盘子目录) 出.网盘子目录 = 'DSH备份'
  if (!出.网盘超时秒) 出.网盘超时秒 = 30
  return 出
}

/** 人能看的字节数。 */
function 格式字节(n) {
  const 数 = Number(n) || 0
  if (数 < 1024) return 数 + ' B'
  if (数 < 1024 * 1024) return (数 / 1024).toFixed(1) + ' KB'
  if (数 < 1024 * 1024 * 1024) return (数 / 1024 / 1024).toFixed(1) + ' MB'
  return (数 / 1024 / 1024 / 1024).toFixed(2) + ' GB'
}

function 用法() {
  console.log(`用法：
  node pull-now.mjs --list                          看网盘上有哪些天
  node pull-now.mjs --date 2026-11-28               拉整天（五层）
  node pull-now.mjs --date 2026-11-28 --layers 会话,索引
  node pull-now.mjs --date 2026-11-28 --file 索引/xxx.json

可选：
  --config <路径>      指定配置文件（默认同目录 backup-config.json）
  --target <路径>      覆盖备份根目录（不覆盖现有备份，落到 <它>\\拉取\\<日期>\\）
  --网盘地址 <url>     覆盖网盘地址
  --网盘令牌 <token>   覆盖网盘令牌
  DSH_HOME / DSH_BACKUP_TARGET / DSH_NETDISK_ADDR / DSH_NETDISK_TOKEN 环境变量同上`)
}

async function main() {
  if (有开关('help') || 有开关('h') || process.argv.length <= 2) {
    用法()
    return
  }

  const { 配置: 原文, 来源 } = await 读配置()
  const 配置 = 归一(原文)
  console.log(`配置  ${来源}`)
  console.log(`目标  ${配置.目标目录}`)
  console.log(`网盘  ${配置.网盘地址} · ${配置.网盘根目录}/${配置.网盘子目录}`)
  if (!配置.网盘令牌) {
    console.log('')
    console.log('⚠ 没有网盘令牌。给 --网盘令牌 <token>，或者设 DSH_NETDISK_TOKEN，')
    console.log('  或者把令牌写进 backup-config.json 的 网盘令牌 字段。')
    process.exitCode = 2
    return
  }

  if (有开关('list')) {
    const 日期们 = await 列出远端日期(配置)
    if (日期们.length === 0) {
      console.log('\n网盘上还没有任何一天的备份。')
      return
    }
    console.log(`\n共 ${日期们.length} 天（新的在前）：`)
    for (const d of 日期们) console.log('  ' + d)
    return
  }

  const 日期 = 取参数('date')
  if (!日期) {
    console.error('\n缺 --date。先用 --list 看有哪些天。')
    process.exitCode = 2
    return
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(日期)) {
    console.error(`\n日期要写成 YYYY-MM-DD，收到的是 "${日期}"`)
    process.exitCode = 2
    return
  }

  // 单文件模式
  const 单 = 取参数('file')
  if (单) {
    console.log('')
    const 结果 = await 拉取一个文件(配置, 日期, 单)
    console.log('✔ ' + 结果.话)
    return
  }

  // 整天（或指定层）
  const 层参数 = 取参数('layers')
  const 层们 = 层参数 ? String(层参数).split(',').map((x) => x.trim()).filter(Boolean) : null
  const 合法 = ['索引', '会话', '应用状态', '人设', '记忆']
  if (层们) {
    const 非法 = 层们.filter((x) => !合法.includes(x))
    if (非法.length > 0) {
      console.error(`\n不认识的层：${非法.join('、')}（只能是 ${合法.join(' / ')}）`)
      process.exitCode = 2
      return
    }
  }

  console.log(`\n拉取 ${日期}（${层们 ? 层们.join(' / ') : '五层全部'}）…`)
  let 上次 = 0
  const 结果 = await 拉取一天(配置, 日期, 层们, (p) => {
    // 每 20 个报一次，太密反而看不清
    if (p.已做 - 上次 >= 20 || p.已做 === p.总) {
      上次 = p.已做
      console.log(`  ${p.已做}/${p.总}  ${basename(p.相对)}`)
    }
  })

  console.log('')
  console.log((结果.成功 ? '✔ ' : '⚠ ') + 结果.话)
  if (结果.失败.length > 0) {
    console.log(`\n失败 ${结果.失败.length} 个（前 10 个）：`)
    for (const f of 结果.失败.slice(0, 10)) console.log('  · ' + f.文件 + '\n    ' + f.错误)
  }
  console.log(`\n落点：${结果.落点}`)
  console.log('（没有覆盖现有备份；要恢复的话从这个目录里自己挑）')
  if (!结果.成功) process.exitCode = 1
}

main().catch((错误) => {
  console.error('\n出错了：' + String((错误 && 错误.stack) || (错误 && 错误.message) || 错误))
  process.exitCode = 1
})
