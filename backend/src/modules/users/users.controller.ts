import { AllowWithoutTwoFactor } from '../auth/two-factor/two-factor.guard';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { UploadInterceptor } from '../uploads/upload.interceptor';
import { CurrentUser, Roles } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { UsersService } from './users.service';
import { AccountExportService } from './account-export.service';
import { Throttle } from '@nestjs/throttler';
import {
  AdminChangeEmailDto,
  DeleteAccountDto,
  ListUsersQuery,
  SuspendUserDto,
  UpdateProfileDto,
  UpdateRoleDto,
} from './dto/user.dto';
import { Audit } from '../audit/audit.decorator';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly exporter: AccountExportService,
  ) {}

  /** Current user's profile */
  @AllowWithoutTwoFactor()
  @Get('me')
  getMe(@CurrentUser('id') userId: string) {
    return this.usersService.findById(userId);
  }

  /** Update current user's profile */
  @AllowWithoutTwoFactor()
  @Patch('me')
  updateMe(@CurrentUser('id') userId: string, @Body() body: UpdateProfileDto) {
    return this.usersService.updateProfile(userId, body);
  }

  /** Set my profile picture (multipart "image": jpg, png or webp); returns the profile with `avatarVariants` */
  @AllowWithoutTwoFactor()
  @Post('me/avatar')
  @HttpCode(HttpStatus.OK)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UploadInterceptor('image', 'avatar'))
  setAvatar(
    @CurrentUser('id') userId: string,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.usersService.setAvatar(userId, image);
  }

  /** Remove my profile picture */
  @AllowWithoutTwoFactor()
  @Delete('me/avatar')
  removeAvatar(@CurrentUser('id') userId: string) {
    return this.usersService.removeAvatar(userId);
  }

  /**
   * Download a copy of everything kept about me (JSON): profile, devices,
   * learning, reviews and questions, orders, gifts, earnings, notifications
   */
  @Throttle({ default: { limit: 3, ttl: 3600_000 } })
  @Audit('user.data_exported', { target: 'user', targetId: 'actor' })
  @Header('Content-Disposition', 'attachment; filename="my-data.json"')
  @Header('Cache-Control', 'private, no-store')
  @Get('me/export')
  exportMe(@CurrentUser('id') userId: string) {
    return this.exporter.export(userId);
  }

  /** Close my account (soft delete: history is kept, the email is freed) */
  @Audit('user.closed_own_account', { target: 'user', targetId: 'actor' })
  @Delete('me')
  deleteMe(@CurrentUser('id') userId: string, @Body() body: DeleteAccountDto) {
    return this.usersService.deleteMe(userId, body);
  }

  /** [Admin] List users */
  @Roles(Role.ADMIN)
  @Get()
  findAll(@Query() query: ListUsersQuery) {
    return this.usersService.findAll(query);
  }

  /** [Admin] Get a user (deleted accounts too: `deletedAt` is set, see /recover) */
  @Roles(Role.ADMIN)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.findForAdmin(id);
  }

  /** [Admin] Change a user's role */
  @Roles(Role.ADMIN)
  @Audit('user.role_changed', { target: 'user', body: ['role'] })
  @Patch(':id/role')
  updateRole(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateRoleDto,
  ) {
    return this.usersService.updateRole(actorId, id, body);
  }

  /**
   * [Admin] Change someone's email when they lost access to the old one
   * `{ email, reason }`: sessions end, both addresses are told
   */
  @Roles(Role.ADMIN)
  @Audit('user.email_changed_by_admin', {
    target: 'user',
    body: ['email', 'reason'],
  })
  @Patch(':id/email')
  changeEmail(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminChangeEmailDto,
  ) {
    return this.usersService.changeEmail(actorId, id, body);
  }

  /** [Admin] Suspend an account: ends every session and blocks logging in */
  @Roles(Role.ADMIN)
  @Audit('user.suspended', { target: 'user', body: ['reason'] })
  @HttpCode(HttpStatus.OK)
  @Post(':id/suspend')
  suspend(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SuspendUserDto,
  ) {
    return this.usersService.suspend(actorId, id, body);
  }

  /** [Admin] Lift a suspension */
  @Roles(Role.ADMIN)
  @Audit('user.unsuspended', { target: 'user' })
  @HttpCode(HttpStatus.OK)
  @Post(':id/unsuspend')
  unsuspend(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.unsuspend(id);
  }

  /** [Admin] Recover a deleted account */
  @Roles(Role.ADMIN)
  @Audit('user.recovered', { target: 'user' })
  @HttpCode(HttpStatus.OK)
  @Post(':id/recover')
  recover(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.recover(id);
  }

  /** [Admin] Delete a user (soft delete, recoverable) */
  @Roles(Role.ADMIN)
  @Audit('user.deleted', { target: 'user' })
  @Delete(':id')
  remove(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.delete(actorId, id);
  }
}
