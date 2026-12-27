import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Audit } from '../audit/audit.decorator';
import { UpdateFeatureFlagDto } from './dto/feature-flag.dto';
import { FeatureFlagsService } from './feature-flags.service';

@ApiTags('Feature flags')
@Controller()
export class FeatureFlagsController {
  constructor(private readonly flags: FeatureFlagsService) {}

  /** Which features are on for the caller (anonymous or logged in). */
  @Public()
  @Get('feature-flags')
  async mine(@CurrentUser() user?: AuthUser) {
    return { flags: await this.flags.evaluateAll(user) };
  }

  @Roles(Role.ADMIN)
  @Get('admin/feature-flags')
  list() {
    return this.flags.list();
  }

  @Audit('feature_flag.updated', {
    target: 'feature_flag',
    targetId: 'key',
    body: ['enabled', 'rolloutPercent', 'roles', 'note'],
  })
  @Roles(Role.ADMIN)
  @Put('admin/feature-flags/:key')
  update(
    @Param('key') key: string,
    @Body() dto: UpdateFeatureFlagDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.flags.update(key, dto, actorId);
  }

  @Audit('feature_flag.reset', { target: 'feature_flag', targetId: 'key' })
  @Roles(Role.ADMIN)
  @Delete('admin/feature-flags/:key')
  reset(@Param('key') key: string) {
    return this.flags.reset(key);
  }
}
