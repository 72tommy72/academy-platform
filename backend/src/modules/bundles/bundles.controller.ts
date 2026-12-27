import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Audit } from '../audit/audit.decorator';
import { RequireFeature } from '../feature-flags/require-feature.decorator';
import { BundlesService } from './bundles.service';
import {
  CreateBundleDto,
  ListBundlesQuery,
  UpdateBundleDto,
} from './dto/bundle.dto';

@ApiTags('Bundles')
@RequireFeature('bundles')
@Controller()
export class BundlesController {
  constructor(private readonly bundles: BundlesService) {}

  /** Published bundles (every course on sale) */
  @Public()
  @Get('bundles')
  list(@Query() query: ListBundlesQuery) {
    return this.bundles.listPublic(query);
  }

  /** [Instructor/admin] My bundles, published or not (admins: all) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('bundles/mine')
  mine(@CurrentUser() user: AuthUser, @Query() query: ListBundlesQuery) {
    return this.bundles.listManaged(user, query);
  }

  /** A bundle with its courses, list price and savings; logged in: `viewer.price` leaves out courses you own */
  @Public()
  @Get('bundles/:idOrSlug')
  findOne(@Param('idOrSlug') idOrSlug: string, @CurrentUser() user?: AuthUser) {
    return this.bundles.findPublic(idOrSlug, user);
  }

  /** [Instructor/admin] Create a bundle of 2-20 courses (instructors: their own) */
  @Audit('bundle.created', {
    target: 'bundle',
    targetId: 'response',
    body: ['title', 'price', 'courseIds', 'isPublished'],
  })
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post('bundles')
  create(@Body() body: CreateBundleDto, @CurrentUser() user: AuthUser) {
    return this.bundles.create(body, user);
  }

  @Audit('bundle.updated', {
    target: 'bundle',
    body: ['title', 'price', 'courseIds', 'isPublished'],
  })
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Patch('bundles/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateBundleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bundles.update(id, body, user);
  }

  @Audit('bundle.deleted', { target: 'bundle' })
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Delete('bundles/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bundles.remove(id, user);
  }
}
