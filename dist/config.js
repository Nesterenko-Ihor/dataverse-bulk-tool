// Рантайм-конфигурация авторизации.
// Пусто → используется публичный client_id (работает только на localhost).
// На проде этот файл ПЕРЕКРЫВАЕТСЯ серверным /etc/dataverse-tool/config.js (nginx),
// куда вписывается Client ID своей App Registration для домена.
window.__DBT_CLIENT_ID__ = ''
