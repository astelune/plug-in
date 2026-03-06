/**
 * 私人小宇宙 - MusicFree 插件 (v2.2.2 缓存加速版)
 */

var BASE_URL = '';

// 内存缓存对象
var cache = {
    token: '',
    tokenExpire: 0,
    list: {}, // 缓存目录内容
    url: {},  // 缓存播放链接
    lastAuthInfo: '' // 记录上次使用的URL、用户名、密码，用于判断是否需要清空缓存
};

function naturalSort(a, b) {
    return a.title.localeCompare(b.title, 'zh-CN', { numeric: true });
}

async function myRequest(url, options) {
    if (!url) return null;
    var response = await fetch(url, {
        method: options.method || 'GET',
        headers: Object.assign({ 'Content-Type': 'application/json' }, options.headers || {}),
        body: options.body ? JSON.stringify(options.body) : null
    });
    return await response.json();
}

// 检查并处理配置变更
function syncAuth() {
    try {
        var userVars = env.getUserVariables();
        var url = (userVars.url || '').trim().replace(/\/$/, '');
        var username = userVars.username || '';
        var password = userVars.password || '';
        var currentAuthInfo = url + ':' + username + ':' + password;

        BASE_URL = url;

        // 如果账号密码或URL变了，立即清空所有内存缓存
        if (cache.lastAuthInfo !== currentAuthInfo) {
            cache.token = '';
            cache.tokenExpire = 0;
            cache.list = {};
            cache.url = {};
            cache.lastAuthInfo = currentAuthInfo;
            return { url, username, password, changed: true };
        }
        return { url, username, password, changed: false };
    } catch (e) {
        return { url: '', username: '', password: '', changed: false };
    }
}

async function getToken() {
    var auth = syncAuth();
    if (!auth.url) return '';
    if (cache.token && Date.now() < cache.tokenExpire) return cache.token;
    
    try {
        if (!auth.username || !auth.password) return '';

        var res = await myRequest(BASE_URL + '/api/auth/login', {
            method: 'POST',
            body: { username: auth.username, password: auth.password }
        });
        if (res && res.data && res.data.token) {
            cache.token = res.data.token;
            cache.tokenExpire = Date.now() + 86400000; 
            return cache.token;
        }
    } catch (e) {}
    return cache.token;
}

module.exports = {
    platform: "私人小宇宙",
    author: "MusicFree",
    version: "2.2.4", 
    srcUrl: "https://github.com/astelune/plug-in/MF-XIMA.js", 
    appVersion: ">0.1.0",

    userVariables: [
        {
            key: 'url',
            name: '星系坐标',
            type: 'text',
        },
        {
            key: 'username',
            name: '宇航员代号',
            type: 'text',
        },
        {
            key: 'password',
            name: '频率暗号',
            type: 'password',
        }
    ],

    getTopLists: async function() {
        syncAuth();
        try {
            var token = await getToken();
            var res = await myRequest(BASE_URL + '/api/fs/list', {
                method: 'POST',
                headers: { 'Authorization': token },
                body: { path: "/", page: 1, per_page: 100 }
            });

            var content = (res && res.data && res.data.content) || [];
            var list = [];
            for (var i = 0; i < content.length; i++) {
                var item = content[i];
                if (item && item.is_dir) {
                    list.push({
                        title: item.name,
                        id: '/' + item.name,
                        coverImg: 'https://p3.music.126.net/tGHU62p_EshSllv7jS6k8A==/109951165034938831.jpg'
                    });
                }
            }
            list.sort(naturalSort);
            return [{ title: "云盘目录", data: list }];
        } catch (e) {
            return [{ title: "加载失败", data: [{ title: String(e), id: "error" }] }];
        }
    },

    getTopListDetail: async function(topItem) {
        syncAuth();
        if (!topItem || topItem.id === 'error') return { musicList: [] };
        
        // 1. 检查目录缓存 (5分钟有效期)
        var now = Date.now();
        if (cache.list[topItem.id] && (now - cache.list[topItem.id].time < 300000)) {
            return { title: topItem.title, musicList: cache.list[topItem.id].data };
        }

        try {
            var token = await getToken();
            var currentPath = topItem.id;

            async function fetchList(p) {
                var r = await myRequest(BASE_URL + '/api/fs/list', {
                    method: 'POST', headers: { 'Authorization': token },
                    body: { path: p, page: 1, per_page: 500 }
                });
                return (r && r.data && r.data.content) || [];
            }

            var contents = await fetchList(currentPath);
            
            // 自动向下探测一级
            if (contents.length > 0) {
                var hasFile = false;
                for(var k=0; k<contents.length; k++) { if(!contents[k].is_dir) { hasFile = true; break; } }
                if(!hasFile) {
                    var dirs = contents.filter(function(i){ return i.is_dir; });
                    dirs.sort(function(a,b){ return a.name.localeCompare(b.name, 'zh-CN', {numeric:true}); });
                    currentPath = currentPath + '/' + dirs[0].name;
                    contents = await fetchList(currentPath);
                }
            }

            var musicList = [];
            for (var j = 0; j < contents.length; j++) {
                var f = contents[j];
                if (f && !f.is_dir) {
                    musicList.push({
                        id: currentPath + '/' + f.name,
                        title: f.name.replace(/\.[^/.]+$/, ""),
                        artist: "私人小宇宙",
                        album: topItem.title,
                        platform: "私人小宇宙"
                    });
                }
            }
            musicList.sort(naturalSort);
            
            // 存入缓存
            cache.list[topItem.id] = { time: now, data: musicList };
            return { title: topItem.title, musicList: musicList };
        } catch (e) {
            return { musicList: [] };
        }
    },

    getMediaSource: async function(musicItem) {
        syncAuth();
        // 检查播放链接缓存 (10分钟有效期)
        var now = Date.now();
        if (cache.url[musicItem.id] && (now - cache.url[musicItem.id].time < 600000)) {
            return { url: cache.url[musicItem.id].url };
        }

        try {
            var token = await getToken();
            var res = await myRequest(BASE_URL + '/api/fs/get', {
                method: 'POST',
                headers: { 'Authorization': token },
                body: { path: musicItem.id }
            });
            
            if (res && res.data && res.data.raw_url) {
                var playUrl = res.data.raw_url;
                cache.url[musicItem.id] = { time: now, url: playUrl };
                return { 
                    url: playUrl,
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36' }
                };
            }
        } catch (e) {}
        return null;
    },

    search: async function() { return { isEnd: true, data: [] }; }
};
