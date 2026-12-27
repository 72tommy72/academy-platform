import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Course } from '../courses/entities/course.entity';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { BundlesController } from './bundles.controller';
import { BundlesService } from './bundles.service';
import { BundleCourse } from './entities/bundle-course.entity';
import { Bundle } from './entities/bundle.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Bundle, BundleCourse, Course, Enrollment]),
  ],
  controllers: [BundlesController],
  providers: [BundlesService],
  exports: [BundlesService],
})
export class BundlesModule {}
