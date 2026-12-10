// Approved versions from Folium catalog commit 3c0b75dbffa1a93abc63f069354524fcbd8614bd. Bundle only descriptors, not mod code.
export const COMMUNITY_ORIGIN = 'https://folium-compound.cielaniska.top'
const styles = [
  ["visualizer52hz", "52Hz", "1.0.1", 377365, "84dd3e513dc78a255fcddbd5434a030d9b2ed5d5a030bd91fb5c162d532b9cef"],
  ["sample-aurora-visualizer", "虹光歌词动画（样例）", "1.0.1", 101228, "e75774234fc42f34a708068911d377194868a4f67afe4ae2c7e593935ec13501"],
  ["go-code-lyrics", "Go Code Lyrics", "1.2.4", 241802, "a8ac43da3e94bb39cadb448997c5a476f8f280670ae77ba92aaf790b350c98c1"],
  ["iron-time", "IronTime", "1.0.0", 311631, "edb8709e9db1e941e53482d93078cf3071d81af42d573638b40f08d537c848bb"],
  ["lizi-001-particles", "LIZI 001 粒子歌词", "1.0.0", 458496, "e31d293d7003ebc40f78ba801be669a823d296ed352a5603520c4204295e5d93"],
  ["lizi-002-starfield", "LIZI 002 星际歌词", "1.0.0", 181829, "35a47d202f1032fc423d2f28b30a05cbb48b4c47f4686e6d3d311a52504489f3"],
  ["lizi-010-embers", "LIZI 010 余烬", "1.0.1", 178084, "74471d7b2df767dd5b914dd3c51df9fccdd994ee1e8bb8dc0430d2964f1cda9b"],
  ["lizi-031-cube", "LIZI 031 CSS 立方体", "1.0.0", 95300, "17c664c82b968fb954722eb3c24295b4a6395d217e5c71960ab3c91cca42d92b"],
  ["lizi-067-etch", "LIZI 067 电蚀刻痕", "1.0.1", 125422, "ab2466496b30c936fa2c504f55ca61e037cdb51d6b0872a3540882d9230ed91a"],
  ["lizi-083-frost", "LIZI 083 霜花结晶", "1.0.1", 128616, "9655306151364e3f942b7b806b7f34eb490289286e9a20d3ad71a05b79ec6aec"],
  ["lizi-099-bioluma", "LIZI 099 生物荧光", "1.0.1", 90377, "615bc42ae02f063809613a64d3ee44cf61711b5a1a01eb82b9c4bcfbc3bd54fc"],
  ["lizi-510-blockwall", "LIZI 510 积木字墙", "1.0.1", 162758, "ff11d39b95e4c47ed2c5ce357d56a8d0a618260e3714dbf7ecdd3b6cf200a5da"],
  ["lizi-542-thunderhead", "LIZI 542 雷暴云砧", "1.0.0", 362085, "f0d670c232fb2566ac21a667fbd5aafa7a21f44039cd7c06742697aa4d2c19c6"],
  ["lizi-552-rainpavilion", "LIZI 552 烟雨江南", "1.0.0", 317866, "1b5b8ef8e25a93396eab66c13d5b85d7c01efdbe49258934c9305ce8fab439b8"],
  ["lizi-559-highway", "LIZI 559 落日公路", "1.0.0", 362307, "0ae03758ba8bd70dc39435f00547b3e65afd97ea7bca593b79f0f9817e4f2c41"],
  ["lizi-561-popart", "LIZI 561 波普网点", "1.0.0", 568311, "9534e9cc2d682b37f37e98ea742b0adc9e353472cf89506d8b66797b381a736b"],
  ["lizi-563-arcade", "LIZI 563 体素街机", "1.0.0", 410530, "88df351e7ad0c90b18b01c8468f716c33365965dd09c4bafb8d38c1960e19834"],
  ["lizi-582-tunnel", "LIZI 582 隧道远光", "1.0.0", 305219, "23d1be5490d7a238150b346c72b92c81c9fed8b231dc6e4a6b4f2090ba2be27e"],
  ["lizi-604-noir", "LIZI 604 黑色电影", "1.0.0", 364739, "bd1676f21732af70bdeacaf9a2d669c2980935f4d51e93aa727f083427c31eef"],
  ["lizi-614-portal", "LIZI 614 非欧传送门", "1.0.0", 398695, "9cd1f8f2e28823c7a476c866eee5a3e4d590e63f4b37cd4b06ef38dbac19eba9"],
  ["lizi-617-underwater", "LIZI 617 水底教室", "1.0.0", 328868, "7d22d729cc688d3db1d87c79f00df812849f3a085bf6532dabd26b37337e02fb"],
  ["lizi-621-overpass", "LIZI 621 末日高架", "1.0.0", 364284, "7dfd6b9070c797105ab4879d4390154c05ffa24396ba1b037623c34664aaf136"],
  ["lizi-628-paperflash", "LIZI 628 纸页快闪", "1.2.1", 199946, "6cb2c5e9ffab810782d760490262dda90a143f043619a68377488e622403dbfe"],
  ["lizi-629-motionpath", "LIZI 629 运动路径", "1.0.1", 282804, "90704b1d75ac8e524499d4d68e933e580e96685a001088fbb1b90d37783eeb35"],
  ["lizi-631-startrack", "LIZI 631 星轨跟拍", "1.0.1", 368942, "b96ae51b276b1586cf426c947ac02de58382962d2be71a7971889abee275b6e5"],
  ["miside-drop", "MiSide 立体掉落歌词", "2.5.3", 88342, "914926064ca0dbf7b0018b46a66374f946423b3d97ddc5eb597431c6e010e514"],
  ["wave-light", "动感波光", "1.6.0", 70737, "66e59bb11ee36c7385d519774ab2850d8b1b5ad217827c1f3419d78d79eda6fe"],
  ["cinerama", "巨幕歌词动画", "1.0.0", 485578, "dbfe5833b8b55781e12d02fff502edb4860ee42835294d4a9628ffa9bf5c9ad1"],
  ["lizi-imessage-504", "已发送 · iMessage 歌词", "1.0.0", 725663, "3f2134039eed875c6d627a069fd66a3c448c65ba4ee2e55226f44b95f8c17b5b"],
  ["room", "房间", "1.0.0", 116075, "048bdd1e3365ea893bd82d2e4d8ed621abb961b3e17ced1e379d52f97ea827c2"],
  ["wenflash", "文闪", "1.1.0", 76936, "9299afae9915397af4a327507f8e8c7a9b7a609732ea146c3d8bd6046ab0fd8e"],
  ["stardrift", "星潮·银河 Stardrift", "1.39.0", 95553, "4a4cd6981075721485272c0255e7528c373927fce92c86f43120c6375a45f416"],
  ["letterpress", "活字印刷", "1.1.8", 121991, "7067b27061be482af495a0b76ebf3fc94deedb8de4ad88fbfae903f4dd6fcdf4"],
  ["sweet-lyrics", "甜甜歌词", "2.4.0", 1255404, "0187fb9c82bc5edd19262630d71563231e9f67f84ae1efd74cc008518463acbf"],
  ["vinyl-disc", "黑胶唱片", "1.8.0", 137273, "1f33d80cc8a412ab4816a7faebb02f6310c48e5263d502ab79b55ef0fbf874d3"],
] as const
export type CommunityMode = `community:${typeof styles[number][0]}`
export const COMMUNITY_STYLES = styles.map(([id, label, version, size, sha256]) => ({
  id, label, version, size, sha256, mode: `community:${id}` as CommunityMode,
  url: `${COMMUNITY_ORIGIN}/downloads/${id}-${version}.zip`,
}))
export type CommunityStyle = typeof COMMUNITY_STYLES[number]
export const findCommunityStyle = (mode: unknown) => COMMUNITY_STYLES.find(style => style.mode === mode)
