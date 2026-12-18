<#if requiredActions?seq_contains("UPDATE_PASSWORD")>
Для восстановления доступа к RiscVCourse задайте новый пароль. На открывшейся странице введите его дважды:
https://confirm.riscvcourse.ru/set-password?action=${link?url('UTF-8')}

После сохранения вы вернётесь на страницу входа.
<#else>
Для завершения регистрации в RiscVCourse подтвердите адрес электронной почты:
https://confirm.riscvcourse.ru/?action=${link?url('UTF-8')}
</#if>

Ссылка одноразовая и действует ${linkExpirationFormatter(linkExpiration)}.
