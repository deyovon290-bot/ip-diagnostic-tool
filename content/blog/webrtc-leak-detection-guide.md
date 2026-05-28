---
title: "WebRTC 泄漏检测：你的真实 IP 正在被暴露吗？"
slug: webrtc-leak-detection-guide
date: 2026-05-28
tags: [WebRTC, IP泄漏, 隐私安全, 浏览器检测]
excerpt: "WebRTC 是一种浏览器技术，但它可能绕过 VPN 泄露你的真实 IP 地址。本文详细介绍 WebRTC 泄漏的原理、检测方法和解决方案。"
author: "网络安全实验室"
---

## 什么是 WebRTC？

WebRTC（Web Real-Time Communication）是一项开源技术，允许浏览器之间进行实时语音通话、视频聊天和点对点数据共享，无需安装任何插件。

然而，WebRTC 在实现过程中有一个著名的安全漏洞：**它会收集你的网络接口信息，包括本地 IP 地址和公网 IP 地址**。

## WebRTC 泄漏的原理

当你的浏览器建立 WebRTC 连接时，它会通过 STUN 服务器收集所有可用的网络候选地址（ICE candidates）。这些候选地址包括：

| 候选地址类型 | 来源 | 可能暴露 |
|------------|------|---------|
| 主机候选 | 本地网络接口 | 192.168.x.x, 10.x.x.x |
| 服务器反射候选 | STUN 服务器 | **你的真实公网 IP** |
| 中继候选 | TURN 服务器 | VPN/代理的 IP |

即使你连接了 VPN，浏览器仍然可能收集到你的真实公网 IP 作为服务器反射候选地址。

## 如何检测 WebRTC 泄漏

### 方法 1：使用本工具的一键检测

1. 访问 [WebRTC 检测页面](/)
2. 点击 "WebRTC" 标签
3. 点击 "检测 WebRTC IP"
4. 比较检测到的 IP 和预期 IP

### 方法 2：手动测试

你也可以通过以下方式手动测试：

1. 打开浏览器开发者工具（F12）
2. 切换到 Console 标签
3. 输入以下代码：

```javascript
const pc = new RTCPeerConnection({iceServers:[]});
pc.createDataChannel('');
pc.createOffer().then(o => pc.setLocalDescription(o));
pc.onicecandidate = e => {
  if(e.candidate) console.log(e.candidate.candidate);
};
```

## WebRTC 泄漏的风险

- 🔴 **隐私暴露**：网站可以获取你的真实 IP，即使用户在使用 VPN
- 🔴 **地理位置泄露**：通过 IP 可以定位到城市级别
- 🟡 **去匿名化**：匿名活动可能与真实身份关联
- 🟡 **绕过区域限制失败**：流媒体检测到真实 IP

## 如何防止 WebRTC 泄漏

### 浏览器级别

1. **Chrome/Edge**：安装 WebRTC Leak Prevent 扩展
2. **Firefox**：在 `about:config` 中设置 `media.peerconnection.enabled = false`
3. **Brave**：默认阻止 WebRTC 泄漏

### VPN 级别

选择支持 WebRTC 泄漏保护的 VPN，它们会在网络级别阻止非 VPN 接口的 WebRTC 请求。

### 系统级别

- 禁用不必要的网络接口
- 使用防火墙规则阻止非 VPN 流量

## 总结

WebRTC 泄漏是 VPN 用户最容易忽视的隐私风险之一。定期使用本工具进行检测，确保你的真实 IP 没有被暴露。
