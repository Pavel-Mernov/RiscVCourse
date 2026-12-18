<#import "template.ftl" as layout>
<@layout.emailLayout>
  <#if requiredActions?seq_contains("UPDATE_PASSWORD")>
    <p>Для восстановления доступа к RiscVCourse задайте новый пароль.</p>
    <p style="margin: 24px 0;">
      <a href="https://confirm.riscvcourse.ru/set-password?action=${link?url('UTF-8')}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#136b5a;color:#ffffff;text-decoration:none;font-weight:700;">
        Задать новый пароль
      </a>
    </p>
    <p style="color:#4d6072;font-size:13px;">На открывшейся странице введите новый пароль дважды. После сохранения вы вернётесь на страницу входа.</p>
    <p style="color:#4d6072;font-size:13px;">Если кнопка не работает, скопируйте адрес: https://confirm.riscvcourse.ru/set-password?action=${link?url('UTF-8')}</p>
  <#else>
    <p>Для завершения регистрации в RiscVCourse подтвердите адрес электронной почты.</p>
    <p style="margin: 24px 0;">
      <a href="https://confirm.riscvcourse.ru/?action=${link?url('UTF-8')}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#136b5a;color:#ffffff;text-decoration:none;font-weight:700;">
        Подтвердить регистрацию
      </a>
    </p>
    <p style="color:#4d6072;font-size:13px;">Если кнопка не работает, скопируйте адрес: https://confirm.riscvcourse.ru/?action=${link?url('UTF-8')}</p>
  </#if>
  <p style="color:#4d6072;font-size:13px;">Ссылка одноразовая и действует ${linkExpirationFormatter(linkExpiration)}.</p>
</@layout.emailLayout>
