import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public, Roles } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Locale } from 'src/common/i18n/locale';
import { RequestLocale } from 'src/common/i18n/locale.decorator';
import { Audit } from '../audit/audit.decorator';
import {
  CreateBannerDto,
  SetFeaturedCoursesDto,
  UpdateBannerDto,
} from './dto/home.dto';
import { HomeService } from './home.service';

@ApiTags('Home')
@Controller()
export class HomeController {
  constructor(private readonly home: HomeService) {}

  /**
   * The home screen in one call: `banners` (in the reader's language),
   * `featured` courses, `popular`, `newest`, `topRated` and `categories`
   */
  @Public()
  @Get('home')
  get(@RequestLocale() locale: Locale) {
    return this.home.home(locale);
  }

  /** [Admin] Every banner (active or not) and the featured courses */
  @Roles(Role.ADMIN)
  @Get('admin/home')
  forAdmin() {
    return this.home.forAdmin();
  }

  /** [Admin] Replace the featured courses `{ courseIds }` (published, in order, up to 20) */
  @Roles(Role.ADMIN)
  @Audit('home.featured_changed', {
    target: 'home',
    targetId: 'actor',
    body: ['courseIds'],
  })
  @Put('admin/featured-courses')
  setFeatured(@Body() body: SetFeaturedCoursesDto) {
    return this.home.setFeatured(body);
  }

  /** [Admin] New home banner (image, link, language, schedule) */
  @Roles(Role.ADMIN)
  @Audit('home.banner_created', { target: 'banner', targetId: 'response' })
  @Post('admin/banners')
  createBanner(@Body() body: CreateBannerDto) {
    return this.home.createBanner(body);
  }

  @Roles(Role.ADMIN)
  @Audit('home.banner_updated', { target: 'banner' })
  @Patch('admin/banners/:id')
  updateBanner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateBannerDto,
  ) {
    return this.home.updateBanner(id, body);
  }

  @Roles(Role.ADMIN)
  @Audit('home.banner_deleted', { target: 'banner' })
  @Delete('admin/banners/:id')
  removeBanner(@Param('id', ParseUUIDPipe) id: string) {
    return this.home.removeBanner(id);
  }
}
