import { Controller, Get, Header } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Public } from 'src/common/decorators/auth.decorators';
import { LOCALES } from 'src/common/i18n/locale';

@ApiTags('App')
@Controller('app')
export class AppConfigController {
  constructor(private readonly config: ConfigService) {}

  /**
   * What the apps need at start: support contacts, legal pages, the refund
   * window, and the oldest app versions still allowed (older ones must update).
   * Empty settings are `null`.
   */
  @Public()
  @Get('config')
  @Header('Cache-Control', 'public, max-age=300')
  get() {
    const value = (key: string) => this.config.get<string>(key) || null;
    return {
      appName: this.config.get<string>('APP_NAME', 'Online Learning Platform'),
      locales: LOCALES,
      support: {
        email: value('SUPPORT_EMAIL'),
        whatsapp: value('SUPPORT_WHATSAPP'),
        phone: value('SUPPORT_PHONE'),
        url: value('SUPPORT_URL'),
      },
      legal: {
        termsUrl: value('TERMS_URL'),
        privacyUrl: value('PRIVACY_URL'),
        refundPolicyUrl: value('REFUND_POLICY_URL'),
      },
      refunds: {
        /** Days after paying during which a refund can be asked for (0: never) */
        requestDays: Number(this.config.get('REFUND_REQUEST_DAYS', 14)),
      },
      mobile: {
        minVersion: {
          ios: value('MIN_APP_VERSION_IOS'),
          android: value('MIN_APP_VERSION_ANDROID'),
        },
        storeUrl: {
          ios: value('APP_STORE_URL'),
          android: value('PLAY_STORE_URL'),
        },
      },
    };
  }
}
